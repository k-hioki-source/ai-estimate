// UI review only: real React screens with synthetic fixtures, no network/backend.
const {build}=require('esbuild');const fs=require('fs'),path=require('path');
const root=process.cwd(),out=path.join(root,'schedule-preview');fs.mkdirSync(out,{recursive:true});
const entry=`import React from 'react';import{createRoot}from'react-dom/client';
import Schedule from './components/cs-works/ProductionSchedule';import Booking from './app/consultations/page';
const day=(n)=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
const admin=!location.search.includes('customer');
const phases=['資料確認・制作準備','制作','社内校正','初稿提出','お客様確認','修正','最終納品'].map((name,i)=>({id:'phase-'+i,name,starts_on:day(i*3-5),ends_on:day(i*3-3),position:i,status:i===0?'complete':i===1?'active':'not_started',planned:i<3?20:0,completed:i===0?20:i===1?8:0,progress:0,is_public:i!==2,notes:i===3?'初稿をご確認いただく予定です。':'',internal_notes:'社内向けの作業メモです。'}));
let projects=JSON.parse(sessionStorage.getItem('schedule-demo')||'null')||[{id:'sample-project-a',title:'取扱説明書のイラスト制作',project_code:'SAMPLE-001',company_name:'サンプル製造株式会社',status:'in_production',confirmed_deadline:day(15),version:0,items:[],phases,progress:{mode:'counts',total:20,unstarted:3,producing:5,proofing:4,finished:8,approved:4,delivered:0,isProofing:true,productionPercent:40,deliveryPercent:0,updatedAt:new Date().toISOString()}},{id:'sample-project-b',title:'製品紹介用カラーイラスト',project_code:'SAMPLE-002',company_name:'サンプル商事株式会社',status:'customer_review',confirmed_deadline:day(8),version:0,items:[],phases:[{...phases[4],id:'b-review',starts_on:day(0),ends_on:day(4)}],progress:{mode:'counts',total:3,unstarted:0,producing:0,proofing:0,finished:3,approved:1,delivered:0,isProofing:false,productionPercent:100,deliveryPercent:0,updatedAt:new Date().toISOString()}}];
const realFetch=window.fetch;
window.fetch=async(url,options={})=>{
 const address=String(url);const body=options.body?JSON.parse(options.body):{};
 if(address.startsWith('/api/cs-works/schedule')){
  if(options.method==='POST'){projects=projects.map(p=>p.id===body.projectId?{...p,phases:body.phases,version:p.version+1,progress:{...body.progress,isProofing:body.progress.proofing>0,productionPercent:body.progress.total?Math.round(body.progress.finished/body.progress.total*100):null,deliveryPercent:body.progress.total?Math.round(body.progress.delivered/body.progress.total*100):null,updatedAt:new Date().toISOString()}}:p);sessionStorage.setItem('schedule-demo',JSON.stringify(projects));}
  const selected=projects.filter(p=>!body.projectId||p.id===body.projectId).map(p=>({...p,phases:p.phases.filter(s=>admin||s.is_public).map(s=>({...s,internal_notes:admin?s.internal_notes:undefined})),progress:{...p.progress,proofing:admin?p.progress.proofing:undefined}}));
  return new Response(JSON.stringify({admin,projects:selected,bookings:[]}),{headers:{'Content-Type':'application/json'}});
 }
 if(address.startsWith('/api/consultations/availability')){const date=new URL(address,location.origin).searchParams.get('date');return new Response(JSON.stringify({slots:['10:00','11:00','14:00','15:30'].map(t=>({start:date+'T'+t+':00+09:00',label:t+' ～ 30分'}))}));}
 if(address.startsWith('/api/consultations/public'))return new Response(JSON.stringify({ok:true,preview:true}));
 // No third-party or production API calls are permitted in this preview.
 return new Response(JSON.stringify({error:'画面確認用のため、この操作は無効です。'}),{status:503});
};
createRoot(document.getElementById('root')).render(location.search.includes('booking')?<Booking/>:<Schedule/>);`;
(async()=>{
await build({stdin:{contents:entry,resolveDir:root,loader:'tsx'},bundle:true,minify:true,outfile:out+'/app.js',platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"','process.env.NEXT_PUBLIC_CSWORKS_SCHEDULE':'"true"','process.env.NEXT_PUBLIC_CSWORKS_PUBLIC_BOOKING':'"true"'},plugins:[{name:'preview-isolation',setup(b){b.onResolve({filter:/supabase\/client$/},()=>({path:'auth',namespace:'mock'}));b.onResolve({filter:/^next\/link$/},()=>({path:'link',namespace:'mock'}));b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:a.path==='auth'?`export const getSupabaseBrowserClient=()=>({auth:{getSession:async()=>({data:{session:{access_token:'preview-only'}}})}})`:`import React from 'react';export default function Link(p){return React.createElement('a',{...p,href:p.href.includes('consultations')?'?booking':''},p.children)}`,loader:'js',resolveDir:root}));}}]});
fs.writeFileSync(out+'/index.html',`<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CS Works 制作スケジュール・画面プレビュー</title><link rel="stylesheet" href="/app.css"><style>body{font-family:Arial,'Noto Sans JP',Meiryo,sans-serif;background:#f1f5f9;margin:0;color:#18324d}header{padding:18px 24px;background:#173e57;color:white}header a{color:white;margin-right:20px;display:inline-block;padding:8px 0}header p{font-size:13px;line-height:1.7;margin:4px 0}#root{max-width:1440px;margin:auto;padding:12px}@media(max-width:600px){header{padding:16px}#root{padding:4px}}</style></head><body><header><strong>CS Works ｜ 制作スケジュール プレビュー</strong><p>サンプルデータによる画面・操作確認用です。実際の案件、予約、メール送信には影響しません。</p><nav><a href="/">管理者画面</a><a href="/?customer">お客様画面</a><a href="/?booking">無料相談予約</a></nav></header><div id="root"></div><script src="/app.js"></script></body></html>`);
console.log('Built isolated UI preview:',out);
})().catch(e=>{console.error(e);process.exit(1)});
