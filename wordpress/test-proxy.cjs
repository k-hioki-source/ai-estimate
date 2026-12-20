const fs=require('node:fs'),ts=require('typescript'),assert=require('node:assert/strict');
const code=ts.transpileModule(fs.readFileSync('app/api/admin/web-manager/pilot/route.ts','utf8'),{
  compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}
}).outputText;
const env={},route={};
let calls=0;
const mock=async(url,options)=>{
  calls++;
  assert.equal(url,'https://www.create-support.co.jp/wp-json/cs-works/v1/pilot');
  assert.equal(options.redirect,'error');
  assert.equal(JSON.parse(options.body).id,undefined);
  return Response.json({id:1,body:'テスト',previous:'元',version:'a'.repeat(64)});
};
new Function('exports','process','require','fetch',code)(route,{env},()=>({requireAdmin:x=>x?{user:{id:x}}:null}),mock);
async function status(admin,action='save',origin='https://cs.test',body='テスト'){
 const r=await route.POST(new Request('https://cs.test/api/admin/web-manager/pilot',{
   method:'POST',headers:{authorization:admin,origin,'Content-Type':'application/json'},
   body:JSON.stringify({action,version:'a'.repeat(64),body,id:50})
 }));
 return r.status;
}
(async()=>{
 assert.equal(await status(''),403);
 assert.equal(await status('owner'),503);
 Object.assign(env,{CSWM_ADMIN_ID:'owner',CSWM_USER:'test',CSWM_APP_PASSWORD:'fixture'});
 assert.equal(await status('admin2'),403);
 assert.equal(await status('owner','publish'),400);
 assert.equal(await status('owner','save','https://other.test'),403);
 assert.equal(await status('owner','save','https://cs.test','[shortcode]'),400);
 assert.equal(calls,0);
 assert.equal(await status('owner'),200);
 assert.equal(await status('owner','restore'),200);
 assert.equal(calls,2);
 console.log('PASS proxy');
})().catch(err=>{console.error(err);process.exitCode=1});
