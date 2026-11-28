const assert=require('node:assert/strict');
const {buildSync}=require('esbuild');
buildSync({entryPoints:['lib/consultation-google.ts'],outfile:'/tmp/csworks-google-guard.cjs',platform:'node',format:'cjs',bundle:true,alias:{'server-only':'./scripts/test-server-only-stub.cjs'}});
const {removeGoogleEvent,createConsultationEvent}=require('/tmp/csworks-google-guard.cjs');
let calls=0;
global.fetch=async()=>{calls++;return {ok:true,status:204};};
(async()=>{
 for(const env of ['preview','development','']){
  process.env.VERCEL_ENV=env;delete process.env.CSWORKS_BOOKING_EXTERNAL_WRITES;
  await assert.rejects(()=>removeGoogleEvent('token','test-calendar','test-event'),/検証用Google/);
  await assert.rejects(()=>createConsultationEvent({},{}),/検証用Google/);
 }
 assert.equal(calls,0);
 process.env.CSWORKS_BOOKING_EXTERNAL_WRITES='test';
 await removeGoogleEvent('token','test-calendar','test-event');assert.equal(calls,1);
 delete process.env.CSWORKS_BOOKING_EXTERNAL_WRITES;process.env.VERCEL_ENV='production';
 await removeGoogleEvent('token','test-calendar','test-event');assert.equal(calls,2);
 console.log('PASS preview/development blocked before fetch; explicit test and production permitted (mocked requests only)');
})().catch(e=>{console.error(e);process.exit(1)});
