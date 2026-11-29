import {zipSync,strToU8} from 'fflate';
import {addDays,dayNumber,phasePercent,type ScheduleProject} from './schedule';
import {isJapaneseNationalHoliday} from '../jp-holidays';
export type ExportOptions={start:string;end:string;admin:boolean;paper:'a4'|'a3'};
export type ExportRow={projectId:string;project:string;company:string;phase:string;start:string;end:string;status:string;percent:number;public:boolean;deadline:boolean};
const statuses={not_started:'未着手',active:'進行中',complete:'完了',paused:'保留'};
export function exportRows(projects:ScheduleProject[],options:ExportOptions):ExportRow[]{
 if(!/^\d{4}-\d{2}-\d{2}$/.test(options.start)||!/^\d{4}-\d{2}-\d{2}$/.test(options.end)||!Number.isFinite(dayNumber(options.start))||!Number.isFinite(dayNumber(options.end))||addDays(options.start,0)!==options.start||addDays(options.end,0)!==options.end||options.start>options.end||dayNumber(options.end)-dayNumber(options.start)>365)throw Error('出力期間は開始日から366日以内で指定してください。');
 return projects.flatMap(p=>{
 const rows:ExportRow[]=p.phases.filter(s=>(options.admin||s.is_public)&&s.starts_on<=options.end&&s.ends_on>=options.start).sort((a,b)=>a.position-b.position).map(s=>({projectId:p.id,project:p.title,company:options.admin?p.company_name??'':'',phase:s.name,start:s.starts_on,end:s.ends_on,status:statuses[s.status],percent:phasePercent(s),public:s.is_public,deadline:false}));
 if(p.confirmed_deadline&&p.confirmed_deadline>=options.start&&p.confirmed_deadline<=options.end)rows.push({projectId:p.id,project:p.title,company:options.admin?p.company_name??'':'',phase:'確約納期',start:p.confirmed_deadline,end:p.confirmed_deadline,status:'確約',percent:0,public:true,deadline:true});
 return rows;
 });
}
const xml=(v:string)=>v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]!));
const col=(n:number):string=>n<26?String.fromCharCode(65+n):col(Math.floor(n/26)-1)+String.fromCharCode(65+n%26);
const excelDate=(s:string)=>dayNumber(s)+25569;
export function scheduleWorkbook(projects:ScheduleProject[],options:ExportOptions):Uint8Array{
 const rows=exportRows(projects,options);if(!rows.length)throw Error('選択した期間に出力する工程・納期がありません。');
 const days=Array.from({length:dayNumber(options.end)-dayNumber(options.start)+1},(_,i)=>addDays(options.start,i));
 const cell=(r:number,c:number,value:string|number,style=0)=>typeof value==='number'?`<c r="${col(c)}${r}" s="${style}"><v>${value}</v></c>`:`<c r="${col(c)}${r}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
 const headers=['案件名',...(options.admin?['会社名']:[]),'工程','開始日','終了日','状態','進捗率'];
 const fixed=headers.length,startIndex=options.admin?3:2,percentIndex=options.admin?6:5;
 const startCol=col(startIndex),endCol=col(startIndex+1),statusCol=col(startIndex+2),percentCol=col(percentIndex),firstDayCol=col(fixed);
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const cachedStatus=(r:ExportRow)=>r.percent>=100?'完了':r.end<today?'遅延':r.start>today?'予定':/お客様確認|確認待ち/.test(r.phase)?'確認待ち':r.status==='保留'?'保留':r.percent>0||r.status==='進行中'?'進行中':'未着手';
 const colors=['2563EB','087F8C','D18A23','DC4C46','8A94A3'];
 const active=`AND(ISNUMBER($${startCol}4),ISNUMBER($${endCol}4),$${startCol}4<=$${endCol}4,${firstDayCol}$3>=$${startCol}4,${firstDayCol}$3<=$${endCol}4)`;
 const colorRules=[
  {color:3,formula:`AND($${statusCol}4="確約",ISNUMBER($${startCol}4),${firstDayCol}$3=$${startCol}4)`},
  {color:4,formula:`AND(${active},$${statusCol}4="完了")`},
  {color:3,formula:`AND(${active},$${statusCol}4="遅延")`},
  {color:2,formula:`AND(${active},OR($${statusCol}4="確認待ち",$${statusCol}4="保留"))`},
  {color:1,formula:`AND(${active},$${statusCol}4="進行中")`},
  {color:0,formula:`AND(${active},OR($${statusCol}4="予定",$${statusCol}4="未着手"))`},
 ];
 const merges=[`A1:${col(options.admin?2:1)}1`,`A2:${col(fixed-1)}2`];
 const groupStarts=new Set<number>();
 for(let i=0;i<rows.length;){let end=i;while(end+1<rows.length&&rows[end+1].projectId===rows[i].projectId)end++;groupStarts.add(i);if(end>i){merges.push(`A${i+4}:A${end+4}`);if(options.admin)merges.push(`B${i+4}:B${end+4}`);}i=end+1;}
 const chartFormula=(line:number,c:number)=>{
 const date=`${col(c)}$3`,start=`$${startCol}${line}`,end=`$${endCol}${line}`,status=`$${statusCol}${line}`,percent=`$${percentCol}${line}`;
 return `IF(${status}="確約",IF(AND(ISNUMBER(${start}),${date}=${start}),"◆",""),IF(AND(ISNUMBER(${start}),ISNUMBER(${end}),${start}<=${end},${date}>=${start},${date}<=${end}),IF(AND(${date}=MAX(${start},$${firstDayCol}$3),ISNUMBER(${percent})),TEXT(${percent},"0%"),""),""))`;
 };
 let sheet=`<row r="1" ht="24" customHeight="1">${cell(1,0,'CS Works 制作スケジュール',1)}</row><row r="2" ht="66" customHeight="1">${cell(2,0,`${options.start} ～ ${options.end} ／ ${options.admin?'社内用（非公開工程を含む）':'お客様用'} ／ 開始日・終了日・進捗率を編集するとチャートが連動（進捗は50%のように入力）。確約納期は開始日で変更。状態はプルダウン選択（進捗率とは別入力）。青=予定、青緑=進行中、橙=確認待ち・保留、灰=完了、赤=遅延・確約納期。CS Worksへの同期なし`)}</row>`;
 sheet+=`<row r="3">${headers.map((h,c)=>cell(3,c,h,1)).join('')}${days.map((d,i)=>cell(3,fixed+i,excelDate(d),4)).join('')}</row>`;
 rows.forEach((r,i)=>{
 const line=i+4,values=[groupStarts.has(i)?r.project:'',...(options.admin?[groupStarts.has(i)?r.company:'']:[]),r.phase,r.start,r.end,r.deadline?'確約':cachedStatus(r),r.deadline?'—':r.percent/100];

 sheet+=`<row r="${line}" ht="30" customHeight="1">`+values.map((v,c)=>cell(line,c,c===startIndex||c===startIndex+1?excelDate(String(v)):v,c===startIndex||c===startIndex+1?2:c===percentIndex&&!r.deadline?3:0)).join('')+days.map((d,c)=>{
 const active=r.deadline?d===r.start:d>=r.start&&d<=r.end;const weekend=[0,6].includes(new Date(d+'T00:00:00Z').getUTCDay())||isJapaneseNationalHoliday(d);
 const cached=active?(r.deadline?'◆':d===(r.start<options.start?options.start:r.start)?`${r.percent}%`:''):'';
 return `<c r="${col(fixed+c)}${line}" s="${weekend?5:0}" t="str"><f>${xml(chartFormula(line,fixed+c))}</f><v>${xml(cached)}</v></c>`;
 }).join('')+'</row>';
 });
 const styles=`<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="3"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/><numFmt numFmtId="165" formatCode="m/d"/><numFmt numFmtId="166" formatCode="0%"/></numFmts><fonts count="2"><font><sz val="10"/><name val="Yu Gothic"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="10"/><name val="Yu Gothic"/></font></fonts><fills count="6"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF18324D"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFF0E8"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FF087F8C"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFB06020"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="8">${[[0,0,0],[0,1,2],[164,0,0],[166,0,0],[165,1,2],[0,0,3],[0,1,4],[0,1,5]].map(([num,font,fill])=>`<xf numFmtId="${num}" fontId="${font}" fillId="${fill}" borderId="0" xfId="0" applyNumberFormat="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>`).join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles><dxfs count="5">${colors.map(color=>`<dxf><font><color rgb="FFFFFFFF"/></font><fill><patternFill patternType="solid"><fgColor rgb="FF${color}"/><bgColor rgb="FF${color}"/></patternFill></fill></dxf>`).join('')}</dxfs></styleSheet>`;
 const files:Record<string,string>={
 '[Content_Types].xml':'<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
 '_rels/.rels':'<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
 'xl/workbook.xml':'<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="制作ガントチャート" sheetId="1" r:id="rId1"/></sheets><calcPr calcId="191029" calcMode="auto" fullCalcOnLoad="1" forceFullCalc="1"/></workbook>',
 'xl/_rels/workbook.xml.rels':'<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
 'xl/styles.xml':styles,
 'xl/worksheets/sheet1.xml':`<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:${col(fixed+days.length-1)}${rows.length+3}"/><sheetViews><sheetView workbookViewId="0"><pane xSplit="${fixed}" ySplit="3" topLeftCell="${col(fixed)}4" activePane="bottomRight" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="20"/><cols><col min="1" max="1" width="14" customWidth="1"/>${options.admin?'<col min="2" max="2" width="17" customWidth="1"/>':''}<col min="${options.admin?3:2}" max="${options.admin?3:2}" width="28" customWidth="1"/><col min="${options.admin?4:3}" max="${fixed}" width="14" customWidth="1"/><col min="${fixed+1}" max="${fixed+days.length}" width="9.3" customWidth="1"/></cols><sheetData>${sheet}</sheetData><autoFilter ref="A3:${col(fixed-1)}${rows.length+3}"/><mergeCells count="${merges.length}">${merges.map(ref=>`<mergeCell ref="${ref}"/>`).join('')}</mergeCells><conditionalFormatting sqref="${firstDayCol}4:${col(fixed+days.length-1)}${rows.length+3}">${colorRules.map((rule,i)=>`<cfRule type="expression" dxfId="${rule.color}" priority="${i+1}" stopIfTrue="1"><formula>${xml(rule.formula)}</formula></cfRule>`).join('')}</conditionalFormatting><dataValidations count="${rows.some(r=>!r.deadline)?2:1}">${rows.some(r=>!r.deadline)?`<dataValidation type="list" allowBlank="0" showInputMessage="1" promptTitle="状態の選択" prompt="状態に応じてチャートの色が変わります。進捗率は別途入力してください。" showErrorMessage="1" errorTitle="一覧から選んでください" error="状態はプルダウンから選択してください。" sqref="${rows.flatMap((r,i)=>r.deadline?[]:[statusCol+(i+4)]).join(' ')}"><formula1>&quot;未着手,予定,進行中,確認待ち,保留,完了,遅延&quot;</formula1></dataValidation>`:''}<dataValidation type="decimal" operator="between" allowBlank="1" showErrorMessage="1" errorTitle="進捗率を確認してください" error="0%から100%の範囲で入力してください。例：50%" sqref="${percentCol}4:${percentCol}${rows.length+3}"><formula1>0</formula1><formula2>1</formula2></dataValidation></dataValidations><pageMargins left="0.25" right="0.25" top="0.4" bottom="0.4" header="0.2" footer="0.2"/><pageSetup paperSize="${options.paper==='a3'?8:9}" orientation="landscape"/></worksheet>`
 };
 return zipSync(Object.fromEntries(Object.entries(files).map(([k,v])=>[k,strToU8(v)])),{level:6});
}
export async function schedulePdf(projects:ScheduleProject[],options:ExportOptions):Promise<Blob>{
 const rows=exportRows(projects,options);if(!rows.length)throw Error('選択した期間に出力する工程・納期がありません。');
 const {jsPDF}=await import('jspdf');await document.fonts.ready;
 const doc=new jsPDF({orientation:'landscape',unit:'mm',format:options.paper,compress:true});
 doc.setProperties({title:'CS Works 制作ガントチャート',subject:`${options.start} ～ ${options.end}`,creator:'CS Works'});
 const days=dayNumber(options.end)-dayNumber(options.start)+1,daysPerPage=options.paper==='a3'?42:28,rowsPerPage=options.paper==='a3'?24:16;
 const pageCount=Math.ceil(days/daysPerPage)*Math.ceil(rows.length/rowsPerPage);let page=0;
 if(pageCount>150)throw Error('PDFが150ページを超えます。対象案件または期間を絞ってください。');
 const canvas=document.createElement('canvas');canvas.width=options.paper==='a3'?2380:1684;canvas.height=options.paper==='a3'?1684:1190;
 const ctx=canvas.getContext('2d');if(!ctx)throw Error('PDF描画を開始できません。');
 function text(value:string,x:number,y:number,max:number,font=18,fill='#18324d'){
  ctx!.font=`${font}px "Yu Gothic", "Noto Sans JP", Meiryo, sans-serif`;ctx!.fillStyle=fill;let v=value;
  while(v.length&&ctx!.measureText(v).width>max)v=v.slice(0,-1);
  if(v!==value){while(v.length&&ctx!.measureText(v+'…').width>max)v=v.slice(0,-1);v+='…';}ctx!.fillText(v,x,y);
 }
 for(let offset=0;offset<days;offset+=daysPerPage){for(let rowOffset=0;rowOffset<rows.length;rowOffset+=rowsPerPage){
  page++;if(page>1)doc.addPage();ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
  const pageStart=addDays(options.start,offset),count=Math.min(daysPerPage,days-offset),pageEnd=addDays(pageStart,count-1);
  text('CS Works 制作ガントチャート',40,60,canvas.width-80,30);
  text(`${pageStart} ～ ${pageEnd} ／ ${options.admin?'社内用（非公開工程を含む）':'お客様用'}`,40,98,canvas.width-80,20);
  const left=canvas.width*.39,right=canvas.width-40,unit=(right-left)/count,top=150,rowHeight=(canvas.height-260)/(rowsPerPage+1);
  ctx.fillStyle='#edf4f8';ctx.fillRect(40,top,canvas.width-80,rowHeight);
  text('案件 ／ 工程・進捗',50,top+rowHeight*.65,left-60,18);
  const visible=rows.slice(rowOffset,rowOffset+rowsPerPage);
  for(let d=0;d<count;d++){
   const date=addDays(pageStart,d),holiday=[0,6].includes(new Date(date+'T00:00:00Z').getUTCDay())||isJapaneseNationalHoliday(date);
   if(holiday){ctx.fillStyle='#fff0e8';ctx.fillRect(left+d*unit,top,unit,rowHeight*(visible.length+1));}
   text(String(Number(date.slice(5,7)))+'月',left+d*unit+3,top+rowHeight*.38,unit-4,12);
   text(String(Number(date.slice(8))),left+d*unit+3,top+rowHeight*.78,unit-4,16);
   ctx.strokeStyle='#dce5ef';ctx.beginPath();ctx.moveTo(left+d*unit,top);ctx.lineTo(left+d*unit,top+rowHeight*(visible.length+1));ctx.stroke();
  }
  visible.forEach((r,i)=>{
   const y=top+rowHeight*(i+1);text(r.project,50,y+rowHeight*.38,left-70,16);
   text(`${r.phase}${r.deadline?'':` ／ ${r.percent}%`}${options.admin&&!r.public?'（非公開）':''}`,50,y+rowHeight*.78,left-70,17);
   const start=Math.max(0,dayNumber(r.start)-dayNumber(pageStart)),end=Math.min(count-1,dayNumber(r.end)-dayNumber(pageStart));
   if(end>=start){ctx.fillStyle=r.deadline?'#b06020':'#087f8c';ctx.fillRect(left+start*unit+2,y+8,(end-start+1)*unit-4,rowHeight-16);if(r.deadline||(end-start+1)*unit>=55)text(r.deadline?'◆':`${r.percent}%`,left+start*unit+5,y+rowHeight*.65,(end-start+1)*unit-8,16,'#fff');}
   ctx.strokeStyle='#dce5ef';ctx.beginPath();ctx.moveTo(40,y+rowHeight);ctx.lineTo(right,y+rowHeight);ctx.stroke();
  });
  text(`出力時点の予定・進捗 ／ 確約納期は◆で表示 ／ ${page} / ${pageCount}`,40,canvas.height-40,canvas.width-80,16);
  doc.addImage(canvas.toDataURL('image/png'),'PNG',0,0,doc.internal.pageSize.getWidth(),doc.internal.pageSize.getHeight());
  await new Promise<void>(resolve=>setTimeout(resolve,0));
 }}
 return doc.output('blob');
}
export function downloadScheduleFile(data:Blob|Uint8Array,name:string){
 const blob=data instanceof Blob?data:new Blob([new Uint8Array(data).buffer],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
 const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
