const fs=require('fs'),assert=require('node:assert/strict');
const{PGlite}=require(process.env.CSWORKS_PGLITE_PATH||'/tmp/csworks-quote-tests/node_modules/@electric-sql/pglite');
const db=new PGlite(),uid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const q=(s,p=[])=>db.query(s,p).then(r=>r.rows), exec=s=>db.exec(s);let n=0,rid=1000;
const actor=n=>exec(`reset role;set role authenticated;select set_config('request.jwt.claim.sub','${uid(n)}',false)`);
const check=async(name,fn)=>{await fn();n++;console.log('PASS',name)};
const reject=(s,p,code)=>assert.rejects(()=>q(s,p),e=>!code||e.code===code);
const item=n=>({item_key:uid(100+n),number:String(n),name:'Synthetic '+n,description:'',amount:3000*n,hours:n});
const doc={schemaVersion:1,pins:[{id:'pin',number:1,x:.5,y:.5,comment:'Change shape'}],strokes:[]};
let quotes={},ids=[],a,b;
async function quoteAndOrder(project){await actor(3);const quote=(await q('select csworks_save_quote($1,null,null,0,$2,$3::jsonb,true,$4) r',[uid(project),'2026-12-31',JSON.stringify([item(1),item(2),item(3)]),uid(++rid)]))[0].r.quote;await actor(project===12?2:1);const ordered=(await q('select csworks_order_quote($1,$2,$3) r',[uid(project),quote.id,uid(++rid)]))[0].r;return{quote,ordered};}
async function context(project=11){return(await q('select csworks_get_illustrations($1) r',[uid(project)]))[0].r;}
async function upload(id,project=11,mime='image/png'){
 const file=uid(++rid),path=uid(project)+'/illustrations/'+id+'/'+file+'.'+(mime==='application/pdf'?'pdf':'png');
 await exec('reset role');await q("insert into storage.objects(bucket_id,name) values('project-files',$1)",[path]);await actor(3);
 return(await q('select csworks_attach_illustration_file($1,$2,$3,$4,$5,$6,100) r',[uid(project),id,file,mime==='application/pdf'?'proof.pdf':'proof.png',path,mime]))[0].r;
}
const start=async xs=> (await q('select csworks_start_illustration_review($1,$2::uuid[],$3) r',[uid(11),xs,uid(++rid)]))[0].r;
const submit=async xs=> (await q('select csworks_submit_illustration_review($1,$2::jsonb,$3) r',[uid(11),JSON.stringify(xs),uid(++rid)]))[0].r;
const result=(id,batchId,action='approval',comment='')=>({illustrationId:id,batchId,action,comment});
(async()=>{
 await exec(fs.readFileSync('scripts/fixtures/csworks-formal-quotes-existing.sql','utf8'));
 await exec(fs.readFileSync('supabase/migrations/20261026_image_annotations.sql','utf8'));
 await exec(fs.readFileSync('supabase/migrations/20261026140000_formal_quote_items.sql','utf8'));
 await exec(`create schema storage;create table storage.objects(bucket_id text,name text,unique(bucket_id,name));
 insert into auth.users values('${uid(1)}'),('${uid(2)}'),('${uid(3)}');insert into profiles(id,email) values('${uid(1)}','a@example.test'),('${uid(2)}','b@example.test'),('${uid(3)}','admin@example.test');update profiles set role='admin' where id='${uid(3)}';
 insert into projects(id,user_id,project_code,title,status) values('${uid(11)}','${uid(1)}','TEST-A','A','quote_requested'),('${uid(12)}','${uid(2)}','TEST-B','B','quote_requested'),('${uid(13)}','${uid(1)}','TEST-LEGACY','Legacy','in_production');`);
 a=await quoteAndOrder(11);await actor(3);await q("update projects set status='in_production' where id=$1",[uid(11)]);
 await exec('reset role');
 await exec(fs.readFileSync('supabase/migrations/20261027010000_illustration_workflow.sql','utf8'));
 await exec(fs.readFileSync('supabase/migrations/20261209000400_email_approval_next_review.sql','utf8'));
 await exec(fs.readFileSync('supabase/migrations/20261209000500_bulk_email_approval_next_review.sql','utf8'));
 await actor(3);
 await check('migration leaves existing accepted projects untouched',async()=>{assert.equal((await context()).project.illustration_workflow,false);assert.equal((await context()).items.length,0)});
 await actor(1);
 await check('customer cannot initialize workflow',()=>reject('select csworks_prepare_illustrations($1)',[uid(11)],'42501'));
 await actor(3);
 await check('admin explicitly materializes accepted items for production already started',async()=>{await q('select csworks_prepare_illustrations($1)',[uid(11)]);const c=await context();ids=c.items.map(x=>x.id);assert.equal(ids.length,3);assert.equal(c.project.status,'in_production');assert.deepEqual(c.items.map(x=>x.name),['Synthetic 1','Synthetic 2','Synthetic 3'])});
 await check('repeated prepare cannot duplicate illustrations',async()=>{await q('select csworks_prepare_illustrations($1)',[uid(11)]);assert.equal((await context()).items.length,3)});
 await check('new orders materialize accepted items atomically',async()=>{b=await quoteAndOrder(12);assert.equal(b.ordered.project.illustration_workflow,true);assert.equal((await context(12)).items.length,3)});
 await actor(1);
 await check('other-project reads and direct RLS rows are denied',async()=>{await reject('select csworks_get_illustrations($1)',[uid(12)],'42501');assert.equal((await q('select * from project_illustrations')).length,3);assert.equal((await q('select * from project_illustration_versions')).length,0)});
 await check('customer cannot upload a version',()=>reject('select csworks_attach_illustration_file($1,$2,$3,$4,$5,$6,100)',[uid(11),ids[0],uid(++rid),'x.png','invalid','image/png'],'42501'));
 await actor(3);
 await check('storage path and object existence are validated',()=>reject('select csworks_attach_illustration_file($1,$2,$3,$4,$5,$6,100)',[uid(11),ids[0],uid(++rid),'x.png','invalid','image/png'],'22023'));
 let versions=[];
 await check('three individual files become separate first versions',async()=>{for(const id of ids)versions.push(await upload(id));assert.equal(versions[0].revision,1);assert.equal(new Set(versions.map(x=>x.file_id)).size,3)});
 await q('select csworks_begin_illustrations($1)',[uid(12)]);
 await check('cross-project attachment denied',()=>reject('select csworks_attach_illustration_file($1,$2,$3,$4,$5,$6,100)',[uid(12),ids[0],uid(++rid),'x.png','invalid','image/png'],'42501'));
 await check('current files can be requested together with independent batches',async()=>{const s=await start(ids);assert.equal(s.project.status,'customer_review');const c=await context();assert.equal(c.items.filter(x=>x.state==='customer_review').length,3);assert.equal(new Set(c.items.map(x=>x.versions[0].review_batch_id)).size,3)});
 let c=await context(),batches=c.items.map(x=>x.versions[0].review_batch_id);
 await check('start request replay does not add a second message or batch',async()=>{const replay=(await q('select csworks_start_illustration_review($1,$2::uuid[],$3) r',[uid(11),ids,uid(rid)]))[0].r;assert.equal(replay.replayed,true);assert.equal((await q('select * from project_review_batches where project_id=$1',[uid(11)])).length,3)});
 await check('email approval atomically advances one illustration and preserves other open reviews', async () => {
  await exec('begin');
  const rejectWithinTransaction = async (sql, args, code) => {
   await exec('savepoint rejection');
   await reject(sql, args, code);
   await exec('rollback to savepoint rejection');
  };
  try {
   const file = uid(501);
   const path = `${uid(11)}/illustrations/${ids[0]}/${file}.png`;
   const sql = 'select csworks_advance_email_approved_review($1,$2,$3,$4,$5,$6,100) r';
   const args = [uid(11), batches[0], file, 'next.png', path, 'image/png'];
   await rejectWithinTransaction(sql, args, '22023');
   assert.equal((await context()).items[0].versions[0].review.state, 'open');
   await exec('reset role');
   await q("insert into storage.objects(bucket_id,name) values('project-files',$1)", [path]);
   await actor(1);
   await rejectWithinTransaction(sql, args, '42501');
   await actor(3);
   const [{ r }] = await q(sql, args);
   assert.equal(r.notificationType, 'review_requested');
   assert.equal((await q(sql, args))[0].r.replayed, true);
   const updated = await context();
   assert.equal(updated.items[0].versions[0].review.state, 'open');
   assert.equal(updated.items[0].versions[1].review.email_approval_next_file_id, file);
   assert.equal(updated.items[0].versions[1].review.state, 'approval');
   assert.equal(updated.items[1].versions[0].review.id, batches[1]);
   await actor(1);
   await rejectWithinTransaction('select csworks_submit_illustration_review($1,$2::jsonb,$3)',
    [uid(11), JSON.stringify([result(ids[0], batches[0])]), uid(502)], '40001');
  } finally {
   await exec('rollback');
   await actor(3);
  }
 });
 await check('bulk email approval opens one notification for all selected proofs and rolls back incomplete submissions', async () => {
  const project = uid(11);
  const request = uid(505);
  const items = ids.slice(0, 2).map((illustrationId, index) => {
   const fileId = uid(506 + index);
   return { illustrationId, fileId, batchId: batches[index], name: 'next.png',
    path: `${project}/illustrations/${illustrationId}/${fileId}.png`, mime: 'image/png', size: 100 };
  });
  const sql = 'select csworks_advance_email_approved_illustrations($1,$2,$3::jsonb) r';
  const args = [project, request, JSON.stringify(items)];
  await exec('begin');
  try {
   await exec('reset role');
   await q("insert into storage.objects(bucket_id,name) values('project-files',$1)", [items[0].path]);
   await actor(3);
   await exec('savepoint incomplete');
   await reject(sql, args, '22023');
   await exec('rollback to savepoint incomplete');
   const unchanged = await context();
   assert.ok(unchanged.items.every(item => item.versions.length === 1 && item.versions[0].review.state === 'open'));
   await exec('reset role');
   await q("insert into storage.objects(bucket_id,name) values('project-files',$1)", [items[1].path]);
   await actor(1);
   await exec('savepoint customer');
   await reject(sql, args, '42501');
   await exec('rollback to savepoint customer');
   await actor(3);
   const [{r}] = await q(sql,args);
   assert.equal(r.operationId,request);
   assert.equal(r.notificationType,'review_requested');
   assert.equal((await q(sql,args))[0].r.replayed,true);
   const updated = await context();
   const changed = updated.items.slice(0, 2);
   for (const [index, item] of changed.entries()) {
    assert.equal(item.versions.length,2);
    assert.equal(item.versions[0].review.state,'open');
    assert.equal(item.versions[0].file_id,items[index].fileId);
    assert.equal(item.versions[1].review.state,'approval');
    assert.equal(item.versions[1].review.email_approval_next_file_id,items[index].fileId);
   }
   assert.equal(changed[0].versions[1].review.message_id,changed[1].versions[1].review.message_id);
   assert.equal(updated.items[2].versions[0].review.id,batches[2]);
   const [operation] = await q('select payload, created_at from project_illustration_operations where id=$1',[request]);
   assert.deepEqual(operation.payload,ids.slice(0, 2));
   const mailTargets = await q('select illustration_id from project_review_batches where project_id=$1 and created_at=(select created_at from project_illustration_operations where id=$2) and illustration_id=any($3::uuid[]) and state=$4',
    [project,request,ids.slice(0, 2),'open']);
   assert.deepEqual(mailTargets.map(row=>row.illustration_id).sort(),ids.slice(0, 2).sort());
   await exec('savepoint replay_changed');
   await reject(sql,[project,request,JSON.stringify(items.map(item=>({...item,name:'other.png'})))],'40001');
   await exec('rollback to savepoint replay_changed');
  } finally {
   await exec('rollback');
   await actor(3);
  }
 });
 await check('upload is blocked while that illustration is under review',()=>assert.rejects(()=>upload(ids[0])));
 await actor(1);
 await check('legacy whole-project approval and revision cannot bypass individual results',async()=>{await reject('select approve_project($1)',[uid(11)],'42501');await reject('select request_project_revision($1)',[uid(11)],'42501')});
 await actor(3);
 await check('legacy start RPC cannot open an unscoped batch',()=>reject('select csworks_start_review($1,$2::uuid[])',[uid(11),[versions[0].file_id]],'40001'));
 // Existing legacy start rejects because project already has open batches; direct legacy insertion guard is also tested.
 await check('direct unscoped review batch insert is rejected even as DB owner',async()=>{await exec('reset role');await reject('insert into project_review_batches(project_id,round_number) values($1,99)',[uid(11)],'42501')});
 await actor(1);
 await check('existing redline save RPC works for selected image/batch',async()=>{await q('select csworks_save_annotations($1,$2,$3,0,$4::jsonb)',[uid(11),batches[1],versions[1].file_id,JSON.stringify(doc)]);await q('select csworks_save_annotations($1,$2,$3,0,$4::jsonb)',[uid(11),batches[2],versions[2].file_id,JSON.stringify(doc)])});
 await check('approval with annotation draft rejected and whole group rolled back',async()=>{await assert.rejects(()=>submit([result(ids[0],batches[0]),result(ids[1],batches[1])]),{code:'22023'});assert.equal((await context()).items[0].state,'customer_review')});
 await check('one approval plus one revision leaves third image open',async()=>{const r=await submit([result(ids[0],batches[0]),result(ids[1],batches[1],'revision_request','Enlarge this part')]);assert.equal(r.project.status,'customer_review');assert.equal(r.notificationType,'revision_requested');const c=await context();assert.deepEqual(c.items.map(x=>x.state),['approved','revision','customer_review']);assert.equal((await q('select state from project_review_batches where id=$1',[batches[2]]))[0].state,'open')});
 await check('unrelated pending redline remains editable after another image was returned',async()=>{const row=(await q('select finalized_at from project_file_annotations where batch_id=$1',[batches[2]]))[0];assert.equal(row.finalized_at,null);await q('select csworks_save_annotations($1,$2,$3,1,$4::jsonb)',[uid(11),batches[2],versions[2].file_id,JSON.stringify(doc)])});
 await check('group result maps both batches to one existing history message',async()=>{const rows=await q('select message_id from project_review_batches where id=any($1::uuid[])',[[batches[0],batches[1]]]);assert.ok(rows[0].message_id);assert.equal(rows[0].message_id,rows[1].message_id)});
 await check('result replay does not duplicate message or freeze unrelated batch',async()=>{const r=(await q('select csworks_submit_illustration_review($1,$2::jsonb,$3) r',[uid(11),JSON.stringify([result(ids[0],batches[0]),result(ids[1],batches[1],'revision_request','Enlarge this part')]),uid(rid)]))[0].r;assert.equal(r.replayed,true);assert.equal((await q('select state from project_review_batches where id=$1',[batches[2]]))[0].state,'open')});
 await check('submitted redlines are immutable',()=>reject('select csworks_save_annotations($1,$2,$3,1,$4::jsonb)',[uid(11),batches[1],versions[1].file_id,JSON.stringify(doc)],'40001'));
 await actor(3);
 await check('approved illustration cannot receive another version',()=>assert.rejects(()=>upload(ids[0]),{code:'40001'}));
 let second;
 await check('revision can upload next draft while another illustration is still being reviewed',async()=>{second=await upload(ids[1]);assert.equal(second.revision,2);assert.equal((await context()).items[0].state,'approved');assert.equal((await context()).items[2].state,'customer_review')});
 await check('invalid grouped start rolls back every selected image',async()=>{const before=(await q('select count(*)::int n from project_review_batches where project_id=$1',[uid(11)]))[0].n;await assert.rejects(()=>start([ids[0],ids[1]]));assert.equal((await q('select count(*)::int n from project_review_batches where project_id=$1',[uid(11)]))[0].n,before);assert.equal((await context()).items[1].versions[0].review_batch_id,null)});
 await check('revision can be resent without closing unrelated review',async()=>{const s=await start([ids[1]]);assert.equal(s.project.status,'customer_review');const third=(await q('select state from project_review_batches where id=$1',[batches[2]]))[0];assert.equal(third.state,'open')});
 c=await context();const secondBatch=c.items[1].versions[0].review_batch_id;
 await actor(1);
 await check('new version has no inherited annotations',async()=>assert.equal((await q('select * from project_file_annotations where batch_id=$1',[secondBatch])).length,0));
 await check('stale old-version submission rejected',()=>assert.rejects(()=>submit([result(ids[1],batches[1])]),{code:'40001'}));
 await check('partial approval uses ordinary customer-message notification, not final approval',async()=>{const r=await submit([result(ids[1],secondBatch)]);assert.equal(r.project.status,'customer_review');assert.equal(r.notificationType,'customer_message')});
 await check('last approval alone marks entire project approved',async()=>{await q('select csworks_save_annotations($1,$2,$3,2,$4::jsonb)',[uid(11),batches[2],versions[2].file_id,JSON.stringify({schemaVersion:1,pins:[],strokes:[]})]);const r=await submit([result(ids[2],batches[2])]);assert.equal(r.project.status,'approved');assert.equal(r.notificationType,'approved');assert.equal((await context()).items.filter(x=>x.state==='approved').length,3)});
 await check('approved results cannot be changed',()=>assert.rejects(()=>submit([result(ids[2],batches[2],'revision_request','Change')]),{code:'40001'}));
 await actor(3);
 await check('cannot disable illustration workflow or jump backwards after approval',async()=>{await reject('update projects set illustration_workflow=false where id=$1',[uid(11)],'42501');await reject("update projects set status='in_production' where id=$1",[uid(11)],'42501')});
 await check('original delivery function still uses frozen order totals after all approvals',async()=>{await q("insert into project_files(project_id,uploaded_by,file_name,storage_path,file_type) values($1,$2,'final.zip','test/final.zip','delivery')",[uid(11),uid(3)]);await q('select deliver_project($1)',[uid(11)]);assert.equal((await q('select total_amount from project_deliveries where project_id=$1',[uid(11)]))[0].total_amount,19800)});
 await check('legacy non-item project still uses existing confirmation flow',async()=>{await q("insert into project_files(id,project_id,uploaded_by,file_name,storage_path,file_type,mime_type) values($1,$2,$3,'legacy.png','test/legacy.png','review','image/png')",[uid(300),uid(13),uid(3)]);await q('select csworks_start_review($1,$2::uuid[])',[uid(13),[uid(300)]]);await actor(1);await q('select csworks_submit_review($1,(select id from project_review_batches where project_id=$1),$2,$3,$4)',[uid(13),uid(++rid),'approval','']);assert.equal((await q('select status from projects where id=$1',[uid(13)]))[0].status,'approved')});
 await actor(3);
 await check('legacy email approval opens a round with only the newly submitted file', async () => {
  const project = uid(13);
  await q("update projects set status='in_production' where id=$1", [project]);
  const [{ r: previous }] = await q('select csworks_start_review($1,$2::uuid[]) r', [project, [uid(300)]]);
  const file = uid(503);
  const path = `${project}/${file}-next.pdf`;
  await exec('reset role');
  await q("insert into storage.objects(bucket_id,name) values('project-files',$1)", [path]);
  await actor(3);
  const sql = 'select csworks_advance_email_approved_review($1,$2,$3,$4,$5,$6,100) r';
  const args = [project,previous.batchId,file,'next.pdf',path,'application/pdf'];
  const [{ r: next }] = await q(sql,args);
  assert.equal(next.project.status, 'customer_review');
  assert.deepEqual(await q('select file_id from project_review_batch_files where batch_id=$1',[next.batchId]), [{file_id:file}]);
  assert.equal((await q(sql,args))[0].r.replayed,true);
  const [old] = await q('select state from project_review_batches where id=$1',[previous.batchId]);
  assert.equal(old.state,'approval');
 });
 await check('helper and direct table writes denied to authenticated',async()=>{await reject('select csworks_materialize_illustrations($1)',[uid(11)],'42501');await reject("update project_illustrations set state='approved' where project_id=$1",[uid(11)],'42501')});
 await check('anonymous new RPCs denied',async()=>{await exec('reset role;set role anon');await reject('select csworks_get_illustrations($1)',[uid(11)],'42501')});
 console.log(n+' illustration DB checks passed (synthetic local fixture).');await db.close();
})().catch(e=>{console.error(e);process.exit(1)});
