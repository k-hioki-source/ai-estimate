const {buildSync}=require('esbuild'),assert=require('node:assert/strict'),fs=require('fs');
const root=process.cwd();
fs.writeFileSync('/tmp/csworks-mail-db.cjs','exports.adminClient=()=>global.__mailDb');
fs.writeFileSync('/tmp/csworks-mail-resend.cjs','exports.Resend=class{emails={send:async(...args)=>global.__mailSend(...args)}}');
buildSync({stdin:{contents:fs.readFileSync('lib/consultation-public.ts','utf8').replace("'./google-calendar-auth'","'/tmp/csworks-mail-db.cjs'"),loader:'ts',resolveDir:root},outfile:'/tmp/csworks-mail-test.cjs',platform:'node',format:'cjs',bundle:true,alias:{'server-only':root+'/scripts/test-server-only-stub.cjs',resend:'/tmp/csworks-mail-resend.cjs'}});
let rows=[],calls=0,fail=false;
global.__mailDb={from(){let filters=[],patch=null,limit=Infinity,single=false;const q={select(){return q},update(p){patch=p;return q},eq(k,v){filters.push(r=>r[k]===v);return q},in(k,v){filters.push(r=>v.includes(r[k]));return q},lt(k,v){filters.push(r=>r[k]<v);return q},gt(k,v){filters.push(r=>r[k]>v);return q},order(){return q},limit(n){limit=n;return q},maybeSingle(){single=true;return q},then(resolve){let selected=rows.filter(r=>filters.every(f=>f(r))).slice(0,limit);if(patch)selected.forEach(r=>Object.assign(r,patch));return Promise.resolve({data:single?selected[0]??null:selected.map(r=>({...r})),error:null}).then(resolve)}};return q}};
global.__mailSend=async()=>{calls++;return fail?{error:{message:'simulated'}}:{data:{id:'sent'}}};
const {sendConsultationMailQueue}=require('/tmp/csworks-mail-test.cjs');
const job=(id,extra={})=>({id,state:'pending',attempts:0,created_at:new Date().toISOString(),booking_id:'booking',recipient:'test@example.test',subject:'test',body:'test',...extra});
(async()=>{
process.env.RESEND_API_KEY='test';process.env.FROM_EMAIL='test@example.test';process.env.CSWORKS_PUBLIC_BOOKING_EMAIL='true';process.env.VERCEL_ENV='preview';rows=[job('1')];await sendConsultationMailQueue();assert.equal(calls,0);
process.env.VERCEL_ENV='production';fail=true;await sendConsultationMailQueue();assert.equal(rows[0].state,'failed');assert.equal(rows[0].attempts,1);fail=false;await sendConsultationMailQueue();assert.equal(rows[0].state,'sent');await sendConsultationMailQueue();assert.equal(calls,2);
rows=[job('2')];await Promise.all([sendConsultationMailQueue(),sendConsultationMailQueue()]);assert.equal(calls,3);
rows=[job('3',{booking_id:null,created_at:new Date(Date.now()-7200000).toISOString()})];await sendConsultationMailQueue();assert.equal(rows[0].state,'expired');assert.equal(calls,3);
rows=[job('4',{state:'sending',locked_at:new Date(Date.now()-700000).toISOString(),attempts:1})];await sendConsultationMailQueue();assert.equal(rows[0].state,'sent');assert.equal(calls,4);
rows=[job('old',{attempts:1,created_at:new Date(Date.now()-86400000).toISOString()}),job('new')];await sendConsultationMailQueue();assert.equal(rows[1].state,'sent');assert.equal(calls,5);
console.log('PASS mail retry, concurrent claim, stale lock recovery, expired verification, preview guard and retry window');
})().catch(e=>{console.error(e);process.exit(1)});
