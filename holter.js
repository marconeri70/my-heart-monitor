(async function(){
'use strict';
const root=document.createElement('section');
root.className='card';root.id='holter';
document.querySelector('#health-connect-card').before(root);
root.innerHTML=`<style>
#holter{color:#19344a;line-height:1.45;text-align:left;font-size:14px;overflow-wrap:anywhere}
#holter summary{cursor:pointer;font-weight:750;padding:9px 0}
#holter details{border-top:1px solid #d5e3ec;margin:12px 0}
#holter button,#holter input,#holter select{box-sizing:border-box;width:100%;margin:5px 0;padding:11px;border-radius:12px;font-size:15px}
#holter button{background:#086a73;color:white;box-shadow:none;border:none}
#holter button.alt{background:#edf4fa;color:#164968}
#holter small{display:block;color:#536778}
#holter pre{font:inherit;white-space:pre-wrap;background:#f1f6fa;padding:12px;border-radius:12px}
#holter .scroll{overflow:auto;max-height:300px}
#holter table{width:100%;font-size:13px;border-collapse:collapse;color:#153a51}
#holter td,#holter th{padding:7px 4px;border-bottom:1px solid #dde7ed;text-align:left;white-space:nowrap}
#holter th{background:#e2eef5;position:sticky;top:0}
#holter canvas{width:100%;height:195px}
#hmPaper{display:none}@media print{body.hmPaper>*:not(#hmPaper){display:none!important}body.hmPaper,#hmPaper{display:block!important;background:white!important;color:black!important;margin:0!important;padding:0!important;width:100%!important;max-width:none!important}#hmPaper pre{white-space:pre-wrap;font:12pt sans-serif}#hmPaper table{width:100%;font-size:10pt}#hmPaper tr{break-inside:avoid}#hmPaper td,#hmPaper th{text-align:left;padding:3px;border-bottom:1px solid #ccc}}
</style><div class="hm-section-kicker">Archivio locale</div><h2>Esami cardiologici</h2>
<small>Holter pressorio ed ECG • PDF con testo nei formati compatibili. Il lettore richiede Internet al primo utilizzo. I referti restano nel browser su questo dispositivo. Conserva gli originali anche altrove.</small>
<input hidden type="file" multiple accept=".pdf,application/pdf"><button>Importa PDF Holter</button><div role="status"></div><div id="hmPreview"></div><div id="hmArchive"></div>`;
const q=s=>root.querySelector(s),status=q('[role=status]'),preview=q('#hmPreview'),archive=q('#hmArchive'),file=q('input');
function el(p,tag,value=''){const e=document.createElement(tag);e.textContent=value;p.append(e);return e}
function btn(p,label,fn,alt=true){const e=el(p,'button',label);if(alt)e.className='alt';e.onclick=async()=>{try{await fn()}catch(err){alert(err.message)}};return e}
function box(p,label){let d=el(p,'details');el(d,'summary',label);return d}
const fmt=t=>t.slice(0,10).split('-').reverse().join('/')+' '+t.slice(11);
function stamp(s){const [day,time]=s.split(' ');return day.split(/[./]/).map(v=>v.padStart(2,'0')).join('-')+'T'+time}
function parse(a){
 const s=a[0],ecg=s.includes('Rapporto HOLTER ECG'),kind=ecg?'ECG':'Pressorio';
 const fail=()=>{throw Error('Formato non riconosciuto o dati incompleti. Nessun salvataggio.')};
 const get=re=>s.match(re)?.[1]||fail();
 const start=stamp(get(/Inizio(?: test)?: *([\d./]+ [\d:]+)/)),end=stamp(get(/(?:Fine|Test concluso): *([\d./]+ [\d:]+)/));
 if(!(Date.parse(start)<Date.parse(end)))fail();
 let rows=[],info={};
 if(ecg){
 for(const [label,key] of Object.entries({'FC media (bpm)':'HR media','FC minima (bpm)':'HR min.','FC massima (bpm)':'HR max.','Battiti':'Battiti totali','Extrasistoli ventricolari':'V totale','Extrasistoli sopraventricolari':'S totale','Pause RR > 2 s':'2000 ms','SDNN (ms)':'SDNN','SDANN (ms)':'SDANN','rMSSD (ms)':'rMSSD','pNN50 (%)':'PNN50'})){
 info[label]=get(new RegExp(key.replace('.','[.]')+'(?: [(][^)]*[)])? *: *([0-9.]+)','i'))}
 for(const [i,page] of a.entries()){
 let m=page.match(/Data: *([\d.]+) Tempo: *([\d:]+) Classe: *([A-Za-z ]+) HR: *(\d+)/);
 if(m)rows.push([stamp(m[1]+' '+m[2]),m[3].trim(),+m[4],i+1])}
 rows.sort((a,b)=>a[0].localeCompare(b[0]));
 }else{
 info={'Media complessiva (mmHg)':get(/Tutte le medie della pressione arteriosa: *([\d./]+)/),'Diurna (mmHg)':get(/Medie diurne della pressione arteriosa: *([\d./]+)/),'Notturna (mmHg)':get(/Medie notturne pressione arteriosa: *([\d./]+)/)};
 for(const m of a.join(' ').matchAll(/(?:^| )(\d+)[+*]* (\d{4}\/\d+\/\d+ \d\d:\d\d) (\d+) (\d+) (\d+) (\d+) (\d+) (\d+)(?= |$)/g)){
 const t=stamp(m[2]);if(+m[1]!==rows.length+1||+m[8]!==0||+m[3]-m[5]!==+m[6]||!Number.isFinite(Date.parse(t))||t<start||t>end)fail();
 rows.push([t,+m[3],+m[5],+m[7],+m[4],+m[6]])}
 if(rows[0]?.[0]!==start||rows.at(-1)?.[0]!==end)fail();
 info['Misurazioni']=rows.length;
 }
 return {id:kind+start,kind,start,end,rows,info,notes:[],ecg}
}
const db=await new Promise((ok,no)=>{const r=indexedDB.open('hm-private-holter',1);r.onupgradeneeded=()=>r.result.createObjectStore('reports',{keyPath:'id'});r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)}).catch(()=>null);
if(!db){status.textContent='Archivio locale non disponibile';return}
function run(method,x){return new Promise((ok,no)=>{let tx=db.transaction('reports',method==='getAll'?'readonly':'readwrite'),st=tx.objectStore('reports'),r=x===undefined?st[method]():st[method](x);tx.oncomplete=()=>ok(r.result);tx.onabort=()=>no(Error('Salvataggio non riuscito. Controlla spazio e duplicati.'))})}
const title=r=>'Holter '+r.kind+' · '+fmt(r.start);
const summary=r=>'Fine '+fmt(r.end)+'\n'+Object.entries(r.info).map(([k,v])=>k+'   '+String(v).replaceAll('.',',')).join('\n');
function table(p,headers,rows){const wrap=el(p,'div');wrap.className='scroll';let t=el(wrap,'table'),h=el(el(t,'thead'),'tr');headers.forEach(k=>el(h,'th',k));let body=el(t,'tbody');for(let row of rows){let tr=el(body,'tr');row.forEach(v=>el(tr,'td',v))}}
const heads=r=>r.ecg?['Data e ora','Classe','bpm','Pag.']:['Data e ora','SYS','DIA','bpm','MAP','PP'];
const display=rows=>rows.map(([t,...v])=>[fmt(t),...v]);
function ecgCharts(p,r){
 const panel=el(p,'div');panel.className='ecgPanel';
 const info=r.info;
 function bars(title,rows,color){
 el(panel,'h4',title);
 const max=Math.max(1,...rows.map(v=>Number(v[1])));
 for(const [name,value] of rows){
 const line=el(panel,'div');line.style='display:flex;justify-content:space-between;gap:6px;margin-top:8px;font-size:15px';
 el(line,'div',name);el(line,'b',Number(value).toLocaleString('it-IT'));
 const rail=el(panel,'div');rail.style='height:10px;border-radius:6px;background:#e6eef4;overflow:hidden';
 el(rail,'div').style='height:100%;border-radius:6px;background:'+color+';width:'+100*Number(value)/max+'%';
 }
 }
 bars('Frequenza cardiaca · bpm',['minima','media','massima'].map(v=>[v[0].toUpperCase()+v.slice(1),info['FC '+v+' (bpm)']]),'#08757c');
 bars('Extrasistoli · conteggio',[['Ventricolari',info['Extrasistoli ventricolari']],['Sopraventricolari',info['Extrasistoli sopraventricolari']]],'#5650b5');
 if(!r.rows.length)return;
 el(panel,'h4','Frequenza nei frammenti · bpm');
 el(panel,'small','Ogni barra corrisponde a una pagina. Gli intervalli tra gli orari sono variabili. Tocca una barra per i dettagli.');
 const out=el(panel,'div');out.setAttribute('aria-live','polite');out.style='font-size:15px;background:#eef6fa;border-radius:12px;padding:10px;margin:10px 0';
 const max=Math.max(1,...r.rows.map(x=>+x[2]));
 const items=[];
 function show(i){
 const [t,c,v,page]=r.rows[i];
 out.textContent=fmt(t)+' · '+v+' bpm · '+c+' · pag. '+page;
 items.forEach((b,j)=>{b.setAttribute('aria-pressed',String(i===j));b.style.background=i===j?'#d8efed':'white'});
 }
 let day='';
 r.rows.forEach(([t,c,v,page],i)=>{
 if(day!==t.slice(0,10)){day=t.slice(0,10);el(panel,'strong',fmt(t).split(' ')[0])}
 const b=el(panel,'button');items.push(b);b.type='button';b.onclick=()=>show(i);
 b.setAttribute('aria-label',fmt(t)+' '+v+' bpm, '+c+', pagina '+page);
 b.style='display:grid;grid-template-columns:78px 1fr 38px;align-items:center;gap:5px;color:#17364b;margin:0;padding:5px 6px;border-radius:9px;min-height:44px;font-variant-numeric:tabular-nums';
 el(b,'div',t.slice(11));const track=el(b,'div');track.style='background:#e8eff4;border-radius:8px';
 el(track,'div').style='height:13px;border-radius:8px;background:#1776ac;width:'+100*v/max+'%';
 el(b,'b',v);
 });
 show(0)
}
function details(p,r){
 if(r.ecg)ecgCharts(p,r);
 el(r.ecg?box(p,'Riepilogo completo e HRV'):p,'pre',summary(r));
 if(r.ecg)el(p,'small','I frammenti ECG sono estratti del PDF. Le frequenze indicate sulle singole pagine possono differire dal riepilogo. Non rappresentano una serie continua.');
 else if(window.Chart){
 let c=el(p,'canvas'),out=el(p,'small','Tocca un punto per leggere la misura. Pressione in mmHg, frequenza in bpm.');
 const data=r.rows,ts=t=>Date.parse(t);
 let holder=document.createElement('div');holder.style='height:220px;position:relative';c.before(holder);holder.append(c);
 new Chart(c,{type:'line',data:{datasets:['SYS','DIA','bpm'].map((label,i)=>({label,data:data.map(v=>({x:ts(v[0]),y:v[i+1]})),borderColor:['#be3657','#1363ab','#008073'][i],pointRadius:2,borderWidth:1.6}))},options:{animation:false,maintainAspectRatio:false,interaction:{mode:'index',intersect:false},plugins:{datalabels:{display:false},tooltip:{callbacks:{title:a=>fmt(data[a[0].dataIndex][0])}}},scales:{x:{type:'linear',ticks:{maxTicksLimit:5,callback:n=>new Date(n).toTimeString().slice(0,5)}}},onClick:(_,a)=>{if(a.length){let [t,s,d,h]=data[a[0].index];out.textContent=fmt(t)+' · '+s+'/'+d+' mmHg · '+h+' bpm'}}}})}
 table(box(p,r.ecg?'Frammenti ECG · '+r.rows.length:'Tutte le misurazioni'),heads(r),display(r.rows))
}
function related(r){
 const a=[],d=window.readHealthConnectImport?.()?.data||{};
 function add(time,source,value){let dt=new Date(time);if(dt>=new Date(r.start)&&dt<=new Date(r.end))a.push([dt,source,value])}
 for(let x of d.heartRate||[])add(x.time,x.source||'Health Connect',x.bpm+' bpm');
 for(let x of d.bloodPressure||[])add(x.time,x.source||'Health Connect',x.systolic+'/'+x.diastolic+' mmHg');
 for(let x of window.leggiMisurazioniLocali?.()||[])if(x.createdAt)add(x.createdAt,'HeartMonitor',x.sis+'/'+x.dia+' mmHg');
 return a.sort((a,b)=>a[0]-b[0]).map(([t,...v])=>[t.toLocaleString('it-IT'),...v])
}
function report(r){
 let p=el(document.body,'section');p.id='hmPaper';el(p,'h2',title(r));el(p,'pre',summary(r));el(p,'p','Trascrizione da verificare sul referto originale. '+(r.ecg?'Solo frammenti ECG.':'Pressioni in mmHg, frequenza in bpm.'));
 table(p,heads(r),display(r.rows));if(r.notes.length)table(p,['Data e ora','Diario'],display(r.notes));
 let a=related(r);if(a.length)table(p,['Data e ora','Altre fonti','Misura'],a);
 document.body.classList.add('hmPaper');const clean=()=>{p.remove();document.body.classList.remove('hmPaper')};window.addEventListener('afterprint',clean,{once:true});window.print()
}
async function render(){
 const list=(await run('getAll')).sort((a,b)=>b.start.localeCompare(a.start));archive.replaceChildren();
 for(const kind of ['ECG','Pressorio']){
 let exams=list.filter(r=>r.kind===kind);
 if(exams.length>1)table(box(archive,'Confronta · '+kind),['Indicatore',...exams.map(r=>fmt(r.start))],Object.keys(exams[0].info).map(k=>[k,...exams.map(r=>r.info[k])]))}
 for(const r of list){
 const p=box(archive,title(r));p.ontoggle=()=>{
 if(!p.open||p.dataset.ready)return;p.dataset.ready='1';details(p,r);
 btn(p,'Scarica PDF originale',()=>{let a=el(p,'a');a.href=URL.createObjectURL(r.pdf);a.download='Holter-'+r.kind+'-'+r.start.slice(0,10)+'.pdf';a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000)});
 const cmp=box(p,'Confronta con Health Connect e misuratore');
 cmp.ontoggle=()=>{if(!cmp.open)return;cmp.querySelectorAll('div,small').forEach(e=>e.remove());let a=related(r);if(a.length)table(cmp,['Data e ora','Fonte','Valore'],a);else el(cmp,'small','Nessuna misura disponibile nello stesso intervallo.')};
 const diary=box(p,'Diario · sintomi e farmaci'),notes=el(diary,'div'),dt=el(diary,'input');dt.type='datetime-local';dt.min=r.start;dt.max=r.end;dt.step='any';dt.value=r.start;
 let input=el(diary,'input');input.placeholder='Sintomo o farmaco assunto';input.maxLength=500;
 function refresh(){notes.replaceChildren();r.notes.forEach(([t,v],i)=>{el(notes,'p',fmt(t)+' · '+v);btn(notes,'Rimuovi nota',async()=>{if(confirm('Rimuovere questa nota?'))await save(r.notes.filter((_,j)=>j!==i))})})}
 async function save(notes){await run('put',{...r,notes});r.notes=notes;refresh()}
 refresh();btn(diary,'Salva nota',async()=>{if(!input.value.trim()||!dt.value||!dt.checkValidity())throw Error('Inserisci la nota e un orario compreso nell’esame.');await save([...r.notes,[dt.value,input.value.trim()]].sort());input.value=''},false);
 btn(p,'Stampa / Salva riepilogo PDF',()=>report(r),false);
 btn(p,'Elimina esame',async()=>{if(confirm('Eliminare esame, PDF e diario dal dispositivo?')){await run('delete',r.id);await render();status.textContent='Esame eliminato.'}})
 }}
}
const pick=q('button');pick.onclick=()=>file.click();
file.onchange=async()=>{
 pick.disabled=true;preview.replaceChildren();status.textContent='Lettura locale in corso…';
 try{
 const base='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/';
 const lib=await import(base+'pdf.min.mjs');lib.GlobalWorkerOptions.workerSrc=base+'pdf.worker.min.mjs';
 for(let pdf of file.files){
 const p=el(preview,'div');el(p,'strong',pdf.name);
 try{
 const doc=await lib.getDocument({data:await pdf.arrayBuffer(),isEvalSupported:false}).promise;let a=[];
 try{for(let i=1;i<=doc.numPages;i++)a.push((await(await doc.getPage(i)).getTextContent()).items.map(v=>v.str).join(' ').replace(/\s+/g,' '))}finally{await doc.destroy()}
 const r=parse(a);r.pdf=pdf;
 if((await run('getAll')).some(x=>x.id===r.id)){el(p,'p','Esame già presente con lo stesso inizio.');continue}
 el(p,'h3',title(r));details(p,r);
 btn(p,'Conferma e salva sul dispositivo',async()=>{await run('add',r);p.remove();await render();status.textContent=title(r)+' salvato.'},false);
 btn(p,'Scarta',()=>p.remove())
 }catch(e){el(p,'p',e.message||'PDF non leggibile.')}
 }
 status.textContent='Controlla i valori con gli originali prima di confermare.'
 }catch{status.textContent='Lettore PDF non disponibile. Controlla la rete e aggiorna il browser.'}finally{file.value='';pick.disabled=false}
};
await render()
})();
