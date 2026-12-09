// Real API/notification handlers, authenticated-client and mail doubles. No network or emails.
const fs=require('fs'),vm=require('vm'),ts=require('typescript'),assert=require('node:assert/strict');
const uid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
function compile(path,require,env={}){const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require,Buffer,console,URL,process:{env:{NEXT_PUBLIC_CSWORKS_ILLUSTRATION_WORKFLOW:'true',NEXT_PUBLIC_SUPABASE_URL:'https://synthetic.invalid',NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'synthetic',SUPABASE_SERVICE_ROLE_KEY:'synthetic-secret',...env}}});return exports}
const req=(body,auth=true)=>({headers:{get:()=>auth?'Bearer synthetic':null},nextUrl:new URL('https://synthetic.invalid?projectId='+uid(11)),json:async()=>body,body:new ReadableStream({start(c){c.enqueue(Buffer.from(typeof body==='string'?body:JSON.stringify(body)));c.close()}})});
function load(state={}){const calls=[],mails=[],shares=[],revoked=[];let authCalls=0;const domain=compile('lib/cs-works/illustrations.ts',()=>{},state.disabled?{NEXT_PUBLIC_CSWORKS_ILLUSTRATION_WORKFLOW:'false'}:{});
 const db={auth:{getUser:async()=>{authCalls++;return{data:{user:state.invalid?null:{id:uid(1)}}}}},rpc:async(name,args)=>{calls.push({name,args});return state.error?{error:{code:state.error,message:state.message}}:{data:{ok:true}}},from(table){const chain={select(){return chain},eq(){return chain},in(key,ids){if(key==='id' && table==='project_file_shares') revoked.push(...ids);return chain},
 update(){return chain},maybeSingle:async()=>({data:state.missingFile?null:{id:uid(30),file_name:'第2稿.png',mime_type:'image/png'}}),single:async()=>({error:null,data:table==='profiles'?{role:state.admin?'admin':'customer',contact_name:'Synthetic',email:'synthetic@example.test'}:table==='projects'?{id:uid(11),project_code:'TEST',user_id:uid(1),title:'Synthetic',status:state.status||'customer_review'}:table==='project_illustration_operations'?(state.missingOperation?null:{project_id:state.wrongProject?uid(12):uid(11),actor_id:state.wrongActor?uid(2):uid(1),notification_type:state.notifType||'revision_requested',message_id:uid(99)}):{message:'Stored immutable review',contact_name:'Synthetic',email:'synthetic@example.test'}})};calls.push(table);return chain}};
 const response={NextResponse:{json:(body,opts)=>({body,...opts,status:opts?.status||200})}};
 const require=n=>n==='next/server'?response:n==='@supabase/supabase-js'?{createClient:()=>db}:n==='@/lib/email'?{sendCsWorksEmail:async b=>{mails.push(b);return{ok:!state.mailFails}}}
 :n==='@/lib/cs-works/project-email-server'?{emailEnabled:()=>false}
 :n==='@/lib/cs-works/file-share-server'?{issueProjectFileShares:async (_,projectId,actorId,fileIds)=>{
  shares.push({projectId,actorId,fileIds});return [{id:uid(40),fileId:uid(30),path:'/api/cs-works/file-share/fixture'}];
 }}:domain;
 const r=compile('app/api/cs-works/illustrations/route.ts',require);const notify=compile('app/api/cs-works/notify/route.ts',require);return{...r,notify,calls,mails,shares,revoked,authCalls:()=>authCalls};
}
let n=0;const check=async(name,fn)=>{await fn();n++;console.log('PASS',name)};
const base={projectId:uid(11),requestId:uid(50)};
(async()=>{
 await check('disabled workflow performs no auth or DB work',async()=>{const r=load({disabled:true});assert.equal((await r.POST(req(base))).status,404);assert.equal((await r.GET(req(base))).status,404);assert.equal(r.authCalls(),0)});
 await check('missing/invalid auth rejected',async()=>{assert.equal((await load().POST(req(base,false))).status,401);assert.equal((await load({invalid:true}).POST(req(base))).status,401)});
 await check('malformed JSON/oversized stream refused',async()=>{assert.equal((await load().POST(req('{'))).status,400);assert.equal((await load().POST(req('x'.repeat(100001)))).status,413)});
 await check('get uses project-scoped authenticated RPC',async()=>{const r=load();await r.GET(req(base));assert.equal(r.calls[0].name,'csworks_get_illustrations')});
 for(const action of ['prepare','begin'])await check(action+' uses admin-validated RPC',async()=>{const r=load();await r.POST(req({...base,action}));assert.equal(r.calls[0].name,'csworks_'+(action==='prepare'?'prepare':'begin')+'_illustrations')});
 await check('duplicate/empty review selection refused',async()=>{for(const ids of [[],[uid(1),uid(1)]])assert.equal((await load().POST(req({...base,action:'start',ids}))).status,400)});
 await check('selection forwards independent illustration IDs',async()=>{const r=load();await r.POST(req({...base,action:'start',ids:[uid(1),uid(2)]}));assert.equal(r.calls[0].name,'csworks_start_illustration_review');assert.equal(r.calls[0].args.p_ids.length,2)});
 await check('revision without comment refused',async()=>assert.equal((await load().POST(req({...base,action:'submit',items:[{illustrationId:uid(1),batchId:uid(2),action:'revision_request',comment:''}]}))).status,400));
 await check('mixed approval/revision forwards snapshot batch IDs',async()=>{const r=load();await r.POST(req({...base,action:'submit',items:[{illustrationId:uid(1),batchId:uid(2),action:'approval',comment:''},{illustrationId:uid(3),batchId:uid(4),action:'revision_request',comment:'Change'}]}));assert.equal(r.calls[0].name,'csworks_submit_illustration_review');assert.equal(r.calls[0].args.p_items.length,2)});
 await check('unsupported and oversized upload metadata refused',async()=>{for(const [mime,size]of [['image/gif',100],['image/png',52428801]])assert.equal((await load().POST(req({...base,action:'attach',illustrationId:uid(1),name:'x',path:'x',mime,size}))).status,400)});
 for(const [error,status]of [['42501',403],['40001',409],['22023',400],['42P01',503]])await check('DB '+error+' maps to safe response',async()=>assert.equal((await load({error}).POST(req({...base,action:'prepare'}))).status,status));
 await check('legacy revision notification remains rejected when another image is still under review',async()=>assert.equal((await load().notify.POST(req({projectId:uid(11),type:'revision_requested'}))).status,409));
 await check('verified individual revision can notify while aggregate project is customer_review',async()=>{const r=load();const response=await r.notify.POST(req({projectId:uid(11),type:'revision_requested',illustrationOperationId:uid(50),message:'Untrusted text'}));assert.equal(response.status,200);assert.equal(r.mails[0].message,'Stored immutable review')});
 await check('partial approval uses existing customer-message mail type',async()=>{const r=load({notifType:'customer_message'});assert.equal((await r.notify.POST(req({projectId:uid(11),type:'customer_message',illustrationOperationId:uid(50)}))).status,200)});
 for(const state of [{wrongActor:true},{wrongProject:true},{missingOperation:true},{notifType:'approved'}])await check('forged/mismatched operation cannot send mail '+JSON.stringify(state),async()=>{const r=load(state);assert.equal((await r.notify.POST(req({projectId:uid(11),type:'revision_requested',illustrationOperationId:uid(50)}))).status,403);assert.equal(r.mails.length,0)});
 await check('disabled workflow does not authorize operation mail',async()=>{const r=load({disabled:true});assert.equal((await r.notify.POST(req({projectId:uid(11),type:'revision_requested',illustrationOperationId:uid(50)}))).status,400)});
 const upload={projectId:uid(11),type:'review_file_uploaded',fileId:uid(30)};
 await check('ordinary upload mail has no external share',async()=>{
  const r=load({admin:true,status:'in_production'});assert.equal((await r.notify.POST(req(upload))).status,200);
  assert.equal(r.shares.length,0);assert.equal(r.mails[0].externalSharePaths,undefined);
 });
 await check('opted-in upload issues a share for the selected file',async()=>{
  const r=load({admin:true,status:'in_production'});assert.equal((await r.notify.POST(req({...upload,includeExternalShare:true}))).status,200);
  assert.equal(r.shares[0].projectId,upload.projectId);assert.equal(r.shares[0].fileIds.join(),upload.fileId);
  assert.equal(r.mails[0].externalSharePaths[upload.fileId],'/api/cs-works/file-share/fixture');
 });
 await check('external share requires admin and project file access',async()=>{
  for(const state of [{admin:false},{admin:true,missingFile:true}]){
   const r=load({...state,status:'in_production'});assert.equal((await r.notify.POST(req({...upload,includeExternalShare:true}))).status,state.admin?404:403);
   assert.equal(r.shares.length,0);
  }
 });
 await check('rejected email revokes freshly issued shares',async()=>{
  const r=load({admin:true,status:'in_production',mailFails:true});
  assert.equal((await r.notify.POST(req({...upload,includeExternalShare:true}))).status,500);
  assert.equal(r.revoked.join(),uid(40));
 });
 console.log(n+' illustration API/notification checks passed.');
})().catch(e=>{console.error(e);process.exit(1)});
