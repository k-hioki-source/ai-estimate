// Real React pages, synthetic Auth/API, localhost only; no email/network access.
const crypto=require('node:crypto'),fs=require('fs'),path=require('path'),os=require('os'),http=require('http'),assert=require('node:assert/strict');
const deps=process.env.CSWORKS_INVITATION_TEST_DEPS||'/tmp/csworks-invitation-tests/node_modules';
const {build}=require(path.join(deps,'esbuild'));const {chromium}=require(path.join(deps,'playwright'));const chromiumPackage=require(path.join(deps,'@sparticuz/chromium/build/index.js'));const chrome=chromiumPackage.default||chromiumPackage;
const root=process.cwd(),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'csworks-invitations-ui-'));const id='00000000-0000-4000-8000-000000000011';const token='a'.repeat(43);let rows=[],calls=[],passed=0,acceptError=false,resumeAvailable=false;
const entry=`import React from 'react';import{createRoot}from'react-dom/client';import Admin from ${JSON.stringify(path.join(root,'app/admin/intakes/page.tsx'))};import Invite from ${JSON.stringify(path.join(root,'app/invite/page.tsx'))};import Login from ${JSON.stringify(path.join(root,'app/login/page.tsx'))};import Signup from ${JSON.stringify(path.join(root,'app/signup/page.tsx'))};const p=location.pathname;createRoot(document.getElementById('root')).render(p==='/admin/intakes'?<Admin/>:p==='/login'?<Login/>:p==='/signup'?<Signup/>:p==='/invite'?<Invite/>:<p>案件詳細</p>);`;
const mock=`const session=()=>JSON.parse(sessionStorage.getItem('fake-auth')||'null');const save=(x)=>sessionStorage.setItem('fake-auth',JSON.stringify(x));export function getSupabaseBrowserClient(){return{auth:{getSession:async()=>({data:{session:session()?{access_token:'synthetic'}:null}}),getUser:async()=>({data:{user:session()}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),signOut:async()=>save(null),signInWithPassword:async({email})=>{save({id:'fake-user',email,role:'customer'});return{}},signUp:async x=>{window.signupInput=x;return{}}},from:()=>({select:()=>({eq:()=>({single:async()=>({data:{role:session()?.role}})})})})}}`;
(async()=>{
 await build({stdin:{contents:entry,resolveDir:root,loader:'tsx'},outfile:path.join(tmp,'bundle.js'),bundle:true,jsx:'automatic',define:{'process.env':'{}','process.env.NEXT_PUBLIC_CSWORKS_INVITATIONS':'"true"','process.env.NEXT_PUBLIC_CSWORKS_FORMAL_QUOTES':'"true"','process.env.NEXT_PUBLIC_CSWORKS_ACCESS_HARDENING':'"true"'},plugins:[{name:'synthetic',setup(b){b.onResolve({filter:/next\/(navigation|link)$/},a=>({path:a.path,namespace:'mock'}));b.onResolve({filter:/lib\/supabase\/client$/},()=>({path:'supabase',namespace:'mock'}));b.onLoad({filter:/.*/,namespace:'mock'},a=>({resolveDir:root,loader:'jsx',contents:a.path==='supabase'?mock:a.path==='next/link'?`import React from 'react';export default function Link(p){return <a {...p}/>}`:`const router={push:p=>location.href=p,replace:p=>location.href=p,refresh(){}};export const useRouter=()=>router;`}))}}]});
 const server=http.createServer(async(req,res)=>{const u=new URL(req.url,'http://localhost');if(u.pathname==='/font.css'){res.setHeader('content-type','text/css');return res.end(fs.readFileSync(path.join(deps,'@fontsource/noto-sans-jp/400.css')))}if(u.pathname.startsWith('/files/')){return res.end(fs.readFileSync(path.join(deps,'@fontsource/noto-sans-jp/files',path.basename(u.pathname))))}if(u.pathname==='/bundle.js'){res.setHeader('content-type','text/javascript');return res.end(fs.readFileSync(path.join(tmp,'bundle.js')))}if(u.pathname.startsWith('/api/')){let raw='';for await(const p of req)raw+=p;const b=raw?JSON.parse(raw):null;calls.push({path:u.pathname,b});res.setHeader('content-type','application/json');if(u.pathname.endsWith('/accept')){if(b.resume){const outcome=resumeAvailable?{projectId:id}:{};resumeAvailable=false;return res.end(JSON.stringify(outcome))}if(acceptError){res.statusCode=403;return res.end(JSON.stringify({error:'この招待は利用できません。'}))}return res.end(JSON.stringify({projectId:id}))}if(!b)return res.end(JSON.stringify({intakes:rows}));if(b.action==='save'){const i={...b.data,id,project_id:id,version:(b.version||0)+1,accepted_at:null,invitations:[],files:[]};rows=[i];return res.end(JSON.stringify({intake:i}))}if(b.action==='send'){rows[0].invitations=[{id,created_at:new Date().toISOString(),expires_at:'2030-01-01',revoked_at:null,accepted_at:null,send_state:'captured'}];return res.end(JSON.stringify({captured:true,preview:{to:rows[0].email,text:'テストメール（未送信）',url:origin+'/invite#'+token}}))}if(b.action==='link'){rows[0].accepted_at=new Date().toISOString();rows[0].invitations[0].accepted_at=rows[0].accepted_at;return res.end(JSON.stringify({projectId:id}))}if(b.action==='revoke'){rows[0].invitations[0].revoked_at=new Date().toISOString();return res.end('{}')}return res.end('{}')}
 res.setHeader('content-type','text/html');res.end('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/font.css"><style>body{font-family:"Noto Sans JP",Arial,sans-serif;margin:0;color:#16334a}input,textarea,select,button{font:inherit;padding:8px;box-sizing:border-box}button{cursor:pointer}.authCard{max-width:460px;margin:32px auto;padding:24px}.authPage{padding:16px}.authForm{display:grid;gap:12px}.authForm input{display:block;width:100%}label{line-height:1.8}.primaryButton{background:#164c83;color:white;padding:10px;border-radius:6px}</style></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>')});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:process.env.CSWORKS_CHROMIUM_PATH||await chrome.executablePath(),args:chrome.args.filter(arg=>arg!=='--single-process'),headless:true});const page=await browser.newPage({viewport:{width:1200,height:1000}});page.setDefaultTimeout(10000);const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
 const test=async(n,f)=>{await f();passed++;console.log('PASS',n)};
 try{
 await page.goto(origin+'/invite');await page.evaluate(()=>sessionStorage.setItem('fake-auth',JSON.stringify({id:'admin',email:'admin@example.test',role:'admin'})));await page.goto(origin+'/admin/intakes');
 await test('admin registers inquiry and two-item quote',async()=>{await page.getByLabel('会社名',{exact:true}).fill('試験会社');await page.getByLabel('担当者名',{exact:true}).fill('担当A');await page.getByLabel('メールアドレス',{exact:true}).fill('a@example.test');await page.getByLabel('案件名',{exact:true}).fill('写真からの線画');await page.getByLabel('依頼内容',{exact:true}).fill('側面図と部分拡大図');await page.getByRole('checkbox').check();await page.getByRole('button',{name:'＋ イラストを追加'}).click();await page.getByLabel('明細1の名前').fill('側面図');await page.getByLabel('明細1の金額').fill('3000');await page.getByLabel('明細1の工数').fill('1');await page.getByRole('button',{name:'＋ イラストを追加'}).click();await page.getByLabel('明細2の名前').fill('拡大図');await page.getByLabel('明細2の金額').fill('6000');await page.getByLabel('明細2の工数').fill('2');await page.getByLabel('正式見積りの納期').fill('2026-12-01');await page.getByText(/税込 9,900円/).waitFor();await page.getByRole('button',{name:'受付案件を保存',exact:true}).click();await page.getByRole('status').waitFor();assert.equal(rows[0].quote_items.length,2)});
 await test('capture displays explicit unsent status and history',async()=>{page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'招待を送信・再送'}).click();await page.getByText('検証用メール（実送信なし）',{exact:true}).waitFor();assert.equal(await page.getByText('テスト捕捉済み（未送信）',{exact:true}).count(),1)});
 await page.evaluate(()=>document.fonts.ready);await page.screenshot({path:path.join(tmp,'admin.png'),fullPage:true});
 await test('dirty changes disable invitation sending',async()=>{await page.getByLabel('案件名',{exact:true}).fill('変更');assert.equal(await page.getByRole('button',{name:'招待を送信・再送'}).isDisabled(),true)});
 await test('mobile form stays in viewport',async()=>{await page.setViewportSize({width:390,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:path.join(tmp,'mobile.png'),fullPage:true})});
 await test('admin sees a verified unlinked member and confirms the selected account and project',async()=>{
  rows[0].registered_customer={id,email:'a@example.test',confirmed:true};
  rows[0].invitations[0].send_state='sent';
  rows[0].invitations[0].intake_version=rows[0].version;
  await page.reload();
  await page.getByRole('button',{name:'開く',exact:true}).click();
  await page.getByRole('cell',{name:'会員登録済み・案件未紐付け'}).waitFor();
  const dialog=page.waitForEvent('dialog');
  const click=page.getByRole('button',{name:'認証済み会員に案件を紐付ける'}).click();
  const confirmation=await dialog;
  assert.match(confirmation.message(),/a@example\.test/);
  assert.match(confirmation.message(),/写真からの線画/);
  await confirmation.accept();await click;
  await page.getByRole('link',{name:/既存の案件画面/}).waitFor();
  assert.deepEqual(calls.find(x=>x.b?.action==='link').b,{action:'link',id,invitationId:id,customerId:id});
 });
 await page.evaluate(()=>sessionStorage.removeItem('fake-auth'));page.once('dialog',d=>d.accept());await page.goto(origin+'/invite#'+token);
 await test('opening invitation strips fragment without consuming token',async()=>{await page.getByText('登録済みの方：ログイン').waitFor();assert.equal(new URL(page.url()).hash,'');assert.equal(calls.filter(x=>x.path.endsWith('/accept')).length,0)});
 await test('signup keeps fixed invitation return path and user-chosen password',async()=>{await page.getByText('初めての方：無料会員登録').click();await page.locator('input[type=email]').fill('a@example.test');await page.locator('input[type=password]').nth(0).fill('Synthetic123!');await page.locator('input[type=password]').nth(1).fill('Synthetic123!');await page.getByRole('button',{name:'無料会員登録',exact:true}).click();await page.getByText('確認メールを送信しました',{exact:true}).waitFor();const data=await page.evaluate(()=>window.signupInput);assert.equal(data.options.emailRedirectTo,origin+'/invite');assert.equal(data.email,'a@example.test');assert.equal(data.options.data.csworks_invitation_hash,crypto.createHash('sha256').update(token).digest('hex'))});
 await test('existing login returns to invitation without a new signup',async()=>{await page.getByText('ログイン画面へ').click();await page.locator('input[type=email]').fill('a@example.test');await page.locator('input[type=password]').fill('Synthetic123!');await page.getByRole('button',{name:'ログイン',exact:true}).click();await page.getByRole('button',{name:'案件を受け取る'}).waitFor();assert.equal(calls.filter(x=>x.path.endsWith('/accept')&&!x.b.resume).length,0)});
 await test('failed acceptance displays error and retains invitation for retry',async()=>{acceptError=true;await page.getByRole('button',{name:'案件を受け取る'}).click();await page.getByRole('alert').waitFor();assert.ok(await page.evaluate(()=>localStorage.getItem('csworks.pendingInvitation')));acceptError=false});
 await page.screenshot({path:path.join(tmp,'invite.png'),fullPage:true});
 await test('explicit acceptance navigates to project and clears bearer',async()=>{await page.getByRole('button',{name:'案件を受け取る'}).click();await page.waitForURL('**/mypage/projects/'+id);assert.equal(await page.evaluate(()=>localStorage.getItem('csworks.pendingInvitation')),null)});
 await test('email confirmation resumes signup in a separate browser context without a stored token',async()=>{
  const context=await browser.newContext();
  try{
   const callback=await context.newPage();
   await callback.addInitScript(()=>sessionStorage.setItem('fake-auth',JSON.stringify({id:'confirmed-user',email:'a@example.test'})));
   resumeAvailable=true;
   await callback.goto(origin+'/invite');
   await callback.waitForURL('**/mypage/projects/'+id);
   assert.equal(await callback.evaluate(()=>localStorage.getItem('csworks.pendingInvitation')),null);
  }finally{await context.close()}
 });
 await test('ordinary login restores the server-side signup invitation after abandonment',async()=>{
  const context=await browser.newContext();
  try{
   const later=await context.newPage();
   await later.goto(origin+'/login');
   await later.locator('input[type=email]').fill('a@example.test');
   await later.locator('input[type=password]').fill('Synthetic123!');
   resumeAvailable=true;
   await later.getByRole('button',{name:'ログイン',exact:true}).click();
   await later.waitForURL('**/mypage/projects/'+id);
  }finally{await context.close()}
 });
 assert.deepEqual(errors,[]);console.log(`${passed} browser checks passed. Internal screenshots: ${tmp}`);
 }catch(e){console.error('PAGE',await page.locator('body').innerText().catch(()=>'(closed)'),'JS',errors,'OVERFLOW',await page.evaluate(()=>[...document.querySelectorAll('*')].filter(e=>e.getBoundingClientRect().right>innerWidth+1).slice(0,10).map(e=>[e.tagName,e.getAttribute('type'),e.getBoundingClientRect().right])).catch(()=>[]));throw e;}finally{await browser.close();await new Promise(r=>server.close(r))}
})().catch(e=>{console.error(e);process.exit(1)});
