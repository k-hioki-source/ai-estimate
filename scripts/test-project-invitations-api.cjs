const fs=require('fs'),vm=require('vm'),ts=require('typescript'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const id='00000000-0000-4000-8000-000000000003';
function load(options={}){
 const calls=[],sends=[];let verified=0;
 const env={CSWORKS_INVITATIONS_ENABLED:'true',NEXT_PUBLIC_CSWORKS_ACCESS_HARDENING:'true',NEXT_PUBLIC_CSWORKS_FORMAL_QUOTES:'true',NEXT_PUBLIC_SUPABASE_URL:'https://synthetic.invalid',NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'synthetic',SUPABASE_SERVICE_ROLE_KEY:'synthetic-service',CSWORKS_APP_ORIGIN:'https://synthetic.invalid',...options.env};
 const db={auth:{getUser:async()=>{verified++;return {data:{user:options.invalid?null:{id,email_confirmed_at:options.unconfirmed?null:"2026-11-30"}},error:options.invalid?{}:null}}},from:()=>({select:()=>({eq:()=>({single:async()=>({data:{role:options.customer?'customer':'admin',company_name:'試験会社<&>',title:'案件<&>',version:1}})})})}),rpc:async(name,args)=>{calls.push({name,args});if(options.error)return {error:{code:options.error}};if(name==='csworks_issue_invitation')return {data:{id,email:'a@example.test',contact_name:'A',expires_at:'2026-12-01T00:00:00Z'}};if(name==='csworks_resume_signup_invitation'||name==='csworks_admin_link_invitation')return {data:{projectId:id}};if(name==='csworks_accept_invitation')return {data:options.acceptError?{error:options.acceptError}:{projectId:id}};return {data:[]}}};
 const req=n=>{if(n==='@supabase/supabase-js')return {createClient:()=>db};if(n==='next/server')return {NextResponse:{json:(body,opts)=>({body,...opts})}};if(n==='crypto')return crypto;if(n==='resend')return {Resend:class{emails={send:async(...a)=>{sends.push(a);return {data:{id:'synthetic-mail'}}}}}};return helper};
 const compile=path=>{const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:req,process:{env},Buffer,URL,console,Date});return exports};
 const helper=compile('lib/cs-works/invitations-server.ts');const admin=compile('app/api/cs-works/intakes/route.ts'),accept=compile('app/api/cs-works/invitations/accept/route.ts');return {admin,accept,calls,sends,verified:()=>verified};
}
const request=(b={},auth=true)=>({headers:{get:()=>auth?'Bearer synthetic':null},body:new ReadableStream({start(c){c.enqueue(Buffer.from(typeof b==='string'?b:JSON.stringify(b)));c.close()}})});
let passed=0;async function test(n,f){await f();console.log('PASS',n);passed++}
(async()=>{
 await test('disabled endpoints perform no auth/database/mail work',async()=>{const r=load({env:{CSWORKS_INVITATIONS_ENABLED:'false'}});assert.equal((await r.admin.POST(request())).status,404);assert.equal((await r.accept.POST(request())).status,404);assert.equal(r.verified(),0);assert.equal(r.calls.length,0)});
 await test('unauthenticated and non-admin cannot create or send',async()=>{assert.equal((await load().admin.POST(request({},false))).status,403);const r=load({customer:true});assert.equal((await r.admin.POST(request({action:'send',id,version:1}))).status,403);assert.equal(r.calls.length,0)});
 await test('invalid bearer is verified and rejected',async()=>assert.equal((await load({invalid:true}).admin.GET(request())).status,403));
 await test('streamed body limit and malformed JSON rejected',async()=>{assert.equal((await load().admin.POST(request('x'.repeat(650001)))).status,400);assert.equal((await load().admin.POST(request('{'))).status,400)});
 await test('mail disabled by default and creates no invite',async()=>{const r=load();assert.equal((await r.admin.POST(request({action:'send',id,version:1}))).status,503);assert.equal(r.calls.length,0)});
 await test('capture never invokes mail provider; hash only persisted',async()=>{const r=load({env:{CSWORKS_INVITATIONS_MAIL_MODE:'capture'}});const result=await r.admin.POST(request({action:'send',id,version:1,email:'attacker@example.test'}));assert.equal(result.status,200);assert.equal(result.body.preview.to,'a@example.test');const token=result.body.preview.url.split('#')[1];assert.match(token,/^[\w-]{43}$/);assert.equal(r.calls[0].args.p_hash,crypto.createHash('sha256').update(token).digest('hex'));assert.ok(!JSON.stringify(r.calls).includes(token));assert.equal(r.sends.length,0);assert.match(result.body.preview.subject,/ご依頼案件の確認/);assert.ok(result.body.preview.text.includes('案件<&>'));assert.ok(result.body.preview.html.includes('案件&lt;&amp;&gt;'));assert.ok(!result.body.preview.html.includes('案件<&>'));assert.ok(result.body.preview.html.includes('href="'+result.body.preview.url+'"'));assert.ok(result.body.preview.text.includes('無料のアカウント登録'));assert.ok(result.body.preview.text.includes('登録済みの方'));assert.equal(result.headers['Cache-Control'],'no-store, private')});
 await test('send passes both mail formats and preserves idempotency (mock provider)',async()=>{const r=load({env:{CSWORKS_INVITATIONS_MAIL_MODE:'send',RESEND_API_KEY:'synthetic',FROM_EMAIL:'sender@example.test'}});assert.equal((await r.admin.POST(request({action:'send',id,version:1}))).status,200);const [mail,opts]=r.sends[0];assert.match(mail.subject,/ご依頼案件の確認/);assert.ok(mail.text.includes('ご依頼案件を確認する'));assert.ok(mail.html.includes('ご依頼案件を確認する'));assert.equal(opts.idempotencyKey,'csworks-invitation/'+id)});
 await test('stale mail labels fail before invitation issuance',async()=>{const r=load({env:{CSWORKS_INVITATIONS_MAIL_MODE:'capture'}});assert.equal((await r.admin.POST(request({action:'send',id,version:2}))).status,503);assert.equal(r.calls.length,0);assert.equal(r.sends.length,0)});
 await test('invalid origin fails before token issuance',async()=>{const r=load({env:{CSWORKS_INVITATIONS_MAIL_MODE:'capture',CSWORKS_APP_ORIGIN:'https://user:pass@example.test/path'}});assert.equal((await r.admin.POST(request({action:'send',id,version:1}))).status,503);assert.equal(r.calls.length,0)});
 await test('accept authenticates then hashes token; ignores injected owner or money',async()=>{const r=load();const token=crypto.randomBytes(32).toString('base64url');const result=await r.accept.POST(request({token,user_id:'evil',quoted_amount:1,status:'ordered'}));assert.equal(result.status,200);assert.deepEqual(Object.keys(r.calls[0].args),['p_hash']);assert.equal(r.verified(),1)});
 await test('accept missing/invalid tokens and rate limit',async()=>{assert.equal((await load().accept.POST(request({},false))).status,401);assert.equal((await load().accept.POST(request({token:'bad'}))).status,400);assert.equal((await load({acceptError:'rate_limited'}).accept.POST(request({token:'a'.repeat(43)}))).status,429)});
 await test('expired/mismatched token exposes no case-specific data',async()=>{const r=await load({acceptError:'invalid_invitation'}).accept.POST(request({token:'a'.repeat(43)}));assert.equal(r.status,403);assert.equal(r.body.projectId,undefined)});
 await test('signup recovery uses authenticated identity and no supplied customer ID',async()=>{
  const r=load();assert.equal((await r.accept.POST(request({resume:true,customerId:id}))).body.projectId,id);
  assert.equal(r.calls[0].name,'csworks_resume_signup_invitation');
  assert.equal(r.calls[0].args,undefined);
  const unconfirmed=load({unconfirmed:true});assert.equal((await unconfirmed.accept.POST(request({resume:true}))).body.projectId,undefined);
  assert.equal(unconfirmed.calls.length,0);
 });
 await test('manual link only calls the admin RPC with the selected IDs',async()=>{
  const body={action:'link',id,invitationId:id,customerId:id,quoted_amount:1};
  assert.equal((await load({customer:true}).admin.POST(request(body))).status,403);
  const r=load();assert.equal((await r.admin.POST(request(body))).body.projectId,id);
  assert.deepEqual(Object.keys(r.calls[0].args),['p_intake','p_invite','p_customer']);
 });
 console.log(`${passed} API checks passed; no network/mail.`);
})().catch(e=>{console.error(e);process.exit(1)});
