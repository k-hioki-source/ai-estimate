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
function exportedStatus(r:ExportRow):string{
 if(r.deadline)return '確約';
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 return r.percent>=100?'完了':r.end<today?'遅延':r.start>today?'予定':/お客様確認|確認待ち/.test(r.phase)?'確認待ち':r.status==='保留'?'保留':r.percent>0||r.status==='進行中'?'進行中':'未着手';

}
export function scheduleWorkbook(projects:ScheduleProject[],options:ExportOptions):Uint8Array{
 const rows=exportRows(projects,options);if(!rows.length)throw Error('選択した期間に出力する工程・納期がありません。');
 const days=Array.from({length:dayNumber(options.end)-dayNumber(options.start)+1},(_,i)=>addDays(options.start,i));
 const cell=(r:number,c:number,value:string|number,style=0)=>typeof value==='number'?`<c r="${col(c)}${r}" s="${style}"><v>${value}</v></c>`:`<c r="${col(c)}${r}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
 const headers=['案件名',...(options.admin?['会社名']:[]),'工程','開始日','終了日','状態','進捗率'];
 const fixed=headers.length,startIndex=options.admin?3:2,percentIndex=options.admin?6:5;
 const startCol=col(startIndex),endCol=col(startIndex+1),statusCol=col(startIndex+2),percentCol=col(percentIndex),firstDayCol=col(fixed);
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
 const line=i+4,values=[groupStarts.has(i)?r.project:'',...(options.admin?[groupStarts.has(i)?r.company:'']:[]),r.phase,r.start,r.end,r.deadline?'確約':exportedStatus(r),r.deadline?'—':r.percent/100];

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
 doc.setProperties({title:'CS Works 制作スケジュール',subject:`${options.start} ～ ${options.end}`,creator:'CS Works'});
 const days=dayNumber(options.end)-dayNumber(options.start)+1;
 const columns=[{title:'案件名',width:170},...(options.admin?[{title:'会社名',width:170}]:[]),{title:'工程',width:210},{title:'開始日',width:120},{title:'終了日',width:120},{title:'状態',width:100},{title:'進捗率',width:85}];
 const left=columns.reduce((sum,c)=>sum+c.width,0),unit=42,rowHeight=56,top=150;
 const width=left+Math.max(days*unit,420),height=top+rowHeight*(rows.length+1)+60;
 const dayWidth=(width-left)/days;
 const canvas=document.createElement('canvas');canvas.width=options.paper==='a3'?3368:2380;canvas.height=options.paper==='a3'?2380:1684;
 const ctx=canvas.getContext('2d');if(!ctx)throw Error('PDF描画を開始できません。');
 ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
 const scale=Math.min((canvas.width-80)/width,(canvas.height-80)/height);
 ctx.translate(40,40);ctx.scale(scale,scale);
 function text(value:string,x:number,y:number,max:number,font=18,fill='#18324d'){
  ctx!.font=`${font}px "Yu Gothic", "Noto Sans JP", Meiryo, sans-serif`;ctx!.fillStyle=fill;ctx!.fillText(value,x,y,max);
 }
 function box(value:string,x:number,y:number,w:number,h:number){
  ctx!.font='18px "Yu Gothic", "Noto Sans JP", Meiryo, sans-serif';
  const lines:string[]=[];let line='';
  for(const c of value){if(line&&ctx!.measureText(line+c).width>w-14){lines.push(line);line='';}line+=c;}if(line)lines.push(line);
  const size=Math.min(18,(h-10)/Math.max(1,lines.length)/1.3),step=size*1.3;
  lines.forEach((v,i)=>text(v,x+7,y+(h-lines.length*step)/2+step*(i+1)-3,w-14,size));
 }
 ctx.fillStyle='#18324d';ctx.fillRect(0,0,width,42);
 text('CS Works 制作スケジュール',10,29,width-20,24,'#fff');
 text(`${options.start} ～ ${options.end} ／ ${options.admin?'社内用（非公開工程を含む）':'お客様用'} ／ 出力時点の予定・進捗`,0,78,width,18);
 text('青：未着手・予定　青緑：進行中　橙：確認待ち・保留　灰：完了　赤：遅延・確約納期（◆）',0,113,width,18);
 const bottom=top+rowHeight*(rows.length+1);
 for(let d=0;d<days;d++){
  const date=addDays(options.start,d);
  if([0,6].includes(new Date(date+'T00:00:00Z').getUTCDay())||isJapaneseNationalHoliday(date)){ctx.fillStyle='#fff0e8';ctx.fillRect(left+d*dayWidth,top+rowHeight,dayWidth,rows.length*rowHeight);}
 }
 ctx.fillStyle='#18324d';ctx.fillRect(0,top,width,rowHeight);
 let x=0;for(const c of columns){text(c.title,x+7,top+34,c.width-14,18,'#fff');x+=c.width;}
 for(let d=0;d<days;d++){const date=addDays(options.start,d);text(`${Number(date.slice(5,7))}/${Number(date.slice(8))}`,left+d*dayWidth+3,top+34,dayWidth-6,16,'#fff');}
 const line=(x1:number,y1:number,x2:number,y2:number)=>{ctx.strokeStyle='#cfd8e2';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();};
 rows.forEach((r,i)=>{
  const y=top+rowHeight*(i+1),status=exportedStatus(r);
  const values=[r.project,...(options.admin?[r.company]:[]),r.phase,r.start,r.end,status,r.deadline?'—':`${r.percent}%`];
  let x=0;values.forEach((v,c)=>{if(c>=(options.admin?2:1))box(v,x,y,columns[c].width,rowHeight);x+=columns[c].width;});
  const start=Math.max(0,dayNumber(r.start)-dayNumber(options.start)),end=Math.min(days-1,dayNumber(r.end)-dayNumber(options.start));
  if(end>=start){
   ctx.fillStyle=status==='確約'||status==='遅延'?'#DC4C46':status==='完了'?'#8A94A3':status==='確認待ち'||status==='保留'?'#D18A23':status==='進行中'?'#087F8C':'#2563EB';
   ctx.fillRect(left+start*dayWidth,y,(end-start+1)*dayWidth,rowHeight);
   text(r.deadline?'◆':`${r.percent}%`,left+start*dayWidth+4,y+34,(end-start+1)*dayWidth-8,18,'#fff');
  }
  line(columns.slice(0,options.admin?2:1).reduce((n,c)=>n+c.width,0),y+rowHeight,width,y+rowHeight);
 });
 // Merge project/company labels over each project's rows, as in the workbook.
 for(let i=0;i<rows.length;){let end=i+1;while(end<rows.length&&rows[end].projectId===rows[i].projectId)end++;
  const y=top+rowHeight*(i+1),h=(end-i)*rowHeight;
  box(rows[i].project,0,y,columns[0].width,h);if(options.admin)box(rows[i].company,columns[0].width,y,columns[1].width,h);
  line(0,y,width,y);i=end;
 }
 x=0;line(0,top,0,bottom);for(const c of columns){x+=c.width;line(x,top,x,bottom);}for(let d=1;d<=days;d++)line(left+d*dayWidth,top,left+d*dayWidth,bottom);
 line(0,bottom,width,bottom);line(0,top+rowHeight,width,top+rowHeight);
 text('CS Works ／ 制作スケジュール ／ 1 / 1',0,height-15,width,16);
 doc.addImage(canvas.toDataURL('image/png'),'PNG',0,0,doc.internal.pageSize.getWidth(),doc.internal.pageSize.getHeight());
 return doc.output('blob');
}
export function downloadScheduleFile(data:Blob|Uint8Array,name:string){
 const blob=data instanceof Blob?data:new Blob([new Uint8Array(data).buffer],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
 const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
