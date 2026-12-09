/* Prüfbuch PSA – App-Logik (Supabase) */
{
const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad=n=>String(n).padStart(2,'0');
const ds=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const pd=s=>{if(!s||!/^\d{4}-\d{2}-\d{2}$/.test(s))return null;const[y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d)};
const today=()=>{const d=new Date();d.setHours(0,0,0,0);return d};
const addM=(s,n)=>{const d=pd(s);if(!d)return null;const day=d.getDate();d.setDate(1);d.setMonth(d.getMonth()+n);d.setDate(Math.min(day,new Date(d.getFullYear(),d.getMonth()+1,0).getDate()));return d};
const diff=d=>Math.round((d-today())/864e5);
const fmt=s=>{const d=typeof s==='string'?pd(s):s;return d?d.toLocaleDateString('de-DE',{day:'2-digit',month:'2-digit',year:'numeric'}):'–'};
const uuid=()=>crypto.randomUUID?crypto.randomUUID():'10000000-1000-4000-8000-100000000000'.replace(/[018]/g,c=>(c^crypto.getRandomValues(new Uint8Array(1))[0]&15>>c/4).toString(16));
const ls={get(k){try{return JSON.parse(localStorage.getItem(k))}catch(e){return null}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}}};

const CATS=['Auffanggurt','Verbindungsmittel','Höhensicherungsgerät','Karabiner','Helm','Seil','Abseil-/Rettungsgerät','Anschlageinrichtung','Sonstiges'];
const CHECKS=['Kennzeichnung und Etikett lesbar','Gurtband/Seil ohne Schnitte, Abrieb, Verfärbung','Nähte vollständig, keine losen Fäden','Metallteile ohne Verformung, Risse, Korrosion','Verschlüsse und Mechanik funktionieren','Falldämpfer/Sturzindikator nicht ausgelöst'];
const RES={pass:'Bestanden',monitor:'Beobachten',fail:'Nicht bestanden'};
const T_ITEMS='pb_items', T_INSP='pb_inspections';

let sb=null, user=null, items=[], loaded=false, filter='alle', query='', sel=new Set(), openId=null, recent=[];

/* ---------- Datenzuordnung ---------- */
const fromRow=r=>({id:r.id,name:r.name,maker:r.maker||'',model:r.model||'',serial:r.serial,tag:r.tag,batch:r.batch||'',category:r.category||'Sonstiges',location:r.location||'',assignee:r.assignee||'',firstUse:r.first_use||'',expiry:r.expiry||'',interval:r.interval_months||12,notes:r.notes||'',retired:!!r.retired,
  inspections:(r[T_INSP]||[]).map(x=>({id:x.id,date:x.date,result:x.result,by:x.inspector,notes:x.notes||'',checks:x.checks||{}}))});
const toRow=it=>({id:it.id,name:it.name,maker:it.maker||'',model:it.model||'',serial:it.serial,tag:it.tag||it.serial,batch:it.batch||'',category:it.category||'Sonstiges',location:it.location||'',assignee:it.assignee||'',first_use:it.firstUse||null,expiry:it.expiry||null,interval_months:+it.interval||12,notes:it.notes||'',retired:!!it.retired});
const inspRow=(x,itemId)=>({id:x.id,item_id:itemId,date:x.date,result:x.result,inspector:x.by,notes:x.notes||'',checks:x.checks||{}});

/* ---------- Status ---------- */
function last(it){const a=(it.inspections||[]).slice().sort((a,b)=>a.date<b.date?1:-1);return a[0]||null}
function status(it){
  if(it.retired)return{k:'ret',t:'Ausgemustert',due:null};
  const l=last(it);
  if(l&&l.result==='fail')return{k:'lock',t:'Gesperrt',due:null};
  const ex=pd(it.expiry);
  if(ex&&ex<today())return{k:'exp',t:'Lebensdauer abgelaufen',due:null};
  if(!l)return{k:'new',t:'Erstprüfung offen',due:null};
  const due=addM(l.date,+it.interval||12), d=diff(due);
  if(d<0)return{k:'over',t:'Überfällig seit '+(-d)+(d===-1?' Tag':' Tagen'),due,d};
  if(d<=30)return{k:'soon',t:d===0?'Heute fällig':'Fällig in '+d+(d===1?' Tag':' Tagen'),due,d};
  return{k:'ok',t:'Einsatzbereit',due,d};
}
const grp=k=>k==='ok'?'ok':k==='soon'?'soon':(k==='over'||k==='new')?'over':(k==='lock'||k==='exp')?'lock':'ret';
const pill=s=>`<span class="pill p-${s.k}">${esc(s.t)}</span>`;

/* ---------- Übersicht ---------- */
function renderOverview(){
  const act=items.filter(i=>!i.retired), c={ok:0,soon:0,over:0,lock:0};
  act.forEach(i=>c[grp(status(i).k)]++);
  const n=act.length, bad=c.over+c.lock;
  $('#headline').textContent=!n?'Noch keine Ausrüstung erfasst':bad?`${bad} von ${n} Teilen nicht einsatzbereit`:c.soon?`${c.soon} Prüfung${c.soon>1?'en':''} in den nächsten 30 Tagen`:'Alles einsatzbereit';
  $('#subline').textContent=n?`${n} aktive Teile · ${items.length-n} ausgemustert`:'Lege das erste Teil an oder scanne ein Etikett.';
  const F=[['ok','Einsatzbereit'],['soon','Bald fällig'],['over','Überfällig / offen'],['lock','Gesperrt / abgelaufen']];
  $('#figs').innerHTML=F.map(([k,t])=>`<div class="fig"><b>${c[k]}</b><span><i class="c-${k}"></i>${t}</span></div>`).join('');
  $('#strip').innerHTML=n?F.filter(([k])=>c[k]).map(([k,t])=>`<div class="c-${k}" style="width:${c[k]/n*100}%" title="${t}: ${c[k]}"></div>`).join(''):'';
  const order={lock:0,exp:0,over:1,new:1,soon:2,ok:3};
  const due=act.map(i=>({i,s:status(i)})).filter(x=>x.s.k!=='ok').sort((a,b)=>order[a.s.k]-order[b.s.k]||(a.s.d??-999)-(b.s.d??-999));
  $('#duelist').innerHTML=due.length?due.slice(0,10).map(({i,s})=>`<div class="row"><button class="nm" data-open="${esc(i.id)}">${esc(i.name)}<span class="meta">${esc(i.serial)} · ${esc(i.location||'ohne Standort')}${s.due?' · fällig '+fmt(s.due):''}</span></button>${pill(s)}${s.k==='lock'||s.k==='exp'?'<span></span>':`<button class="btn sm" data-insp="${esc(i.id)}">Prüfen</button>`}</div>`).join('')
    :`<div class="empty">${n?'Nichts fällig in den nächsten 30 Tagen.':'Noch keine Ausrüstung.'}</div>`;
  const cats={};act.forEach(i=>{const k=i.category||'Sonstiges';(cats[k]=cats[k]||{n:0,ok:0,soon:0,over:0,lock:0}).n++;cats[k][grp(status(i).k)]++});
  $('#cats').innerHTML=Object.entries(cats).sort((a,b)=>b[1].n-a[1].n).map(([k,v])=>`<div class="cat"><div><span>${esc(k)}</span><span>${v.n}</span></div><div class="mini">${['ok','soon','over','lock'].filter(x=>v[x]).map(x=>`<div class="c-${x}" style="width:${v[x]/v.n*100}%"></div>`).join('')}</div></div>`).join('')||'<p class="sub">Keine Daten.</p>';
}

/* ---------- Inventar ---------- */
const FILTERS=[['alle','Alle aktiven'],['over','Überfällig / offen'],['soon','Bald fällig'],['lock','Gesperrt / abgelaufen'],['ok','Einsatzbereit'],['ret','Ausgemustert']];
function visible(){
  const q=query.trim().toLowerCase();
  return items.filter(i=>{const g=grp(status(i).k);
    if(filter==='alle'?g==='ret':g!==filter)return false;
    return !q||[i.name,i.serial,i.tag,i.batch,i.location,i.assignee,i.category,i.maker,i.model].join(' ').toLowerCase().includes(q)})
   .sort((a,b)=>a.name.localeCompare(b.name,'de'));
}
function renderInventory(){
  $('#chips').innerHTML=FILTERS.map(([k,t])=>{const n=items.filter(i=>{const g=grp(status(i).k);return k==='alle'?g!=='ret':g===k}).length;return `<button class="chip" data-filter="${k}" aria-pressed="${filter===k}">${t} · ${n}</button>`}).join('');
  const v=visible();
  for(const id of [...sel])if(!items.some(i=>i.id===id))sel.delete(id);
  $('#bulk').hidden=!sel.size;$('#bulkn').textContent=sel.size+' ausgewählt';
  const all=v.length&&v.every(i=>sel.has(i.id));
  $('#tbl').innerHTML=v.length?`<thead><tr><th><input type="checkbox" id="selall" aria-label="Alle auswählen" ${all?'checked':''}></th><th>Ausrüstung</th><th>Kategorie</th><th>Standort / Person</th><th>Nächste Prüfung</th><th>Status</th></tr></thead><tbody>`+
    v.map(i=>{const s=status(i);return `<tr class="${sel.has(i.id)?'sel':''}"><td data-l="Auswahl"><input type="checkbox" data-sel="${esc(i.id)}" ${sel.has(i.id)?'checked':''} aria-label="Auswählen"></td><td data-l="Ausrüstung"><span><button class="nm" data-open="${esc(i.id)}">${esc(i.name)}</button><small>${esc(i.serial)}${i.maker?' · '+esc(i.maker):''}</small></span></td><td data-l="Kategorie">${esc(i.category)}</td><td data-l="Standort"><span>${esc(i.location||'–')}<small>${esc(i.assignee||'')}</small></span></td><td data-l="Nächste Prüfung" class="nowrap">${s.due?fmt(s.due):s.k==='new'?'vor Erstnutzung':'–'}</td><td data-l="Status">${pill(s)}</td></tr>`}).join('')+'</tbody>'
    :`<tbody><tr><td><div class="empty">Keine Treffer. ${query?'Suche anpassen oder ':''}<button class="btn sm" data-act="new">Ausrüstung anlegen</button></div></td></tr></tbody>`;
}

/* ---------- Scannen ---------- */
function findCode(code){const c=code.trim().toLowerCase();if(!c)return null;return items.find(i=>[i.tag,i.serial].some(x=>(x||'').toLowerCase()===c))||items.find(i=>(i.batch||'').toLowerCase()===c)||null}
function doScan(code){
  code=String(code||'').trim();if(!code)return;
  const it=findCode(code);
  recent=[{code,id:it?.id||null},...recent.filter(r=>r.code!==code)].slice(0,6);
  if(navigator.vibrate)navigator.vibrate(60);
  route('scannen');
  const r=$('#scanres');
  if(it){const s=status(it);
    r.innerHTML=`<p class="sub" style="margin:0 0 6px">Gefunden für <b>${esc(code)}</b></p><h3 style="font-size:28px">${esc(it.name)}</h3><p style="margin:8px 0 14px">${pill(s)}</p><div class="facts" style="margin:0 0 18px"><div><span>Seriennummer</span><b>${esc(it.serial)}</b></div><div><span>Standort</span><b>${esc(it.location||'–')}</b></div><div><span>Letzte Prüfung</span><b>${last(it)?fmt(last(it).date):'–'}</b></div><div><span>Nächste Prüfung</span><b>${s.due?fmt(s.due):'–'}</b></div></div><div class="acts"><button class="btn pri" data-insp="${esc(it.id)}">Prüfung durchführen</button><button class="btn" data-open="${esc(it.id)}">Details</button></div>`;
  } else r.innerHTML=`<p class="sub" style="margin:0 0 6px">Kein Treffer für</p><h3 style="font-size:28px;overflow-wrap:anywhere">${esc(code)}</h3><p>Dieser Code ist noch keinem Teil zugeordnet.</p><button class="btn pri" data-newcode="${esc(code)}">Als neue Ausrüstung anlegen</button>`;
  renderRecent();
  r.scrollIntoView({block:'nearest'});
}
function renderRecent(){
  $('#recent').innerHTML=recent.length?recent.map(r=>{const it=items.find(i=>i.id===r.id);return `<div class="row" style="grid-template-columns:minmax(0,1fr) auto"><button class="nm" data-scan="${esc(r.code)}">${esc(it?it.name:'Unbekannter Code')}<span class="meta">${esc(r.code)}</span></button>${it?pill(status(it)):'<span class="pill p-ret">Neu</span>'}</div>`}).join(''):'<p class="sub" style="margin:0">Noch nichts gescannt.</p>';
}

/* Kamera: BarcodeDetector (QR, Data-Matrix, Barcodes) wenn vorhanden, sonst jsQR */
let camStream=null, camLoop=0;
async function startCamera(){
  if(!navigator.mediaDevices?.getUserMedia)return toast('Kamera wird von diesem Browser nicht unterstützt.');
  openPanel(`<div class="ph"><h3>Kamera-Scan</h3><button class="btn sm" data-act="close">Schließen</button></div><div class="pb"><div class="cam"><video id="vid" playsinline muted></video></div><p class="sub" style="margin:14px 0 0;text-align:center">QR-Code, Data-Matrix oder Barcode in den Rahmen halten.</p></div>`);
  try{camStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false})}
  catch(e){closePanel();return toast('Kein Kamerazugriff. Bitte im Browser erlauben.')}
  const v=$('#vid');if(!v){stopCamera();return}
  v.srcObject=camStream;await v.play().catch(()=>{});
  let det=null;
  if('BarcodeDetector' in window){try{const f=await BarcodeDetector.getSupportedFormats();det=new BarcodeDetector({formats:['qr_code','data_matrix','code_128','code_39','ean_13'].filter(x=>f.includes(x))})}catch(e){det=null}}
  const c=document.createElement('canvas'),x=c.getContext('2d',{willReadFrequently:true});
  const id=++camLoop;
  const tick=async()=>{
    if(id!==camLoop||!camStream)return;
    if(v.readyState>=2){
      let code=null;
      try{
        if(det){const r=await det.detect(v);if(r[0])code=r[0].rawValue}
        else if(typeof jsQR==='function'){const k=Math.min(1,640/v.videoWidth);c.width=v.videoWidth*k;c.height=v.videoHeight*k;x.drawImage(v,0,0,c.width,c.height);const r=jsQR(x.getImageData(0,0,c.width,c.height).data,c.width,c.height);if(r)code=r.data}
      }catch(e){}
      if(code){closePanel();doScan(code);return}
    }
    setTimeout(tick,200);
  };
  tick();
}
function stopCamera(){camLoop++;if(camStream){camStream.getTracks().forEach(t=>t.stop());camStream=null}}

/* NFC (Chrome auf Android) */
async function readNFC(){
  try{
    const r=new NDEFReader();await r.scan();toast('NFC bereit: Etikett an das Handy halten.');
    r.onreading=e=>{let code='';for(const rec of e.message.records){if(rec.recordType==='text'||rec.recordType==='url'){try{code=new TextDecoder(rec.encoding||'utf-8').decode(rec.data)}catch(_){}}if(code)break}doScan(code||e.serialNumber)};
    r.onreadingerror=()=>toast('NFC-Etikett konnte nicht gelesen werden.');
  }catch(e){toast('NFC nicht verfügbar oder nicht erlaubt.')}
}

function readQR(file){
  const img=new Image(),url=URL.createObjectURL(file);
  img.onload=()=>{const c=document.createElement('canvas'),k=Math.min(1,1200/Math.max(img.width,img.height));c.width=img.width*k;c.height=img.height*k;const x=c.getContext('2d');x.drawImage(img,0,0,c.width,c.height);URL.revokeObjectURL(url);
    if(typeof jsQR!=='function')return toast('QR-Leser nicht geladen');
    const r=jsQR(x.getImageData(0,0,c.width,c.height).data,c.width,c.height);r&&r.data?doScan(r.data):toast('Kein QR-Code im Bild erkannt');$('#qrfile').value=''};
  img.onerror=()=>toast('Bild konnte nicht gelesen werden');img.src=url;
}

/* ---------- Panel ---------- */
function openPanel(html){$('#panel').innerHTML=html;$('#ov').classList.add('on');document.body.style.overflow='hidden';const f=$('#panel').querySelector('input,button');f&&f.focus()}
function closePanel(){stopCamera();$('#ov').classList.remove('on');document.body.style.overflow='';openId=null}
function qrSvg(text){try{if(typeof qrcode!=='function')return '';const q=qrcode(0,'M');q.addData(text);q.make();return q.createSvgTag({cellSize:4,margin:0,scalable:true})}catch(e){return ''}}
function showItem(id){
  const it=items.find(i=>i.id===id);if(!it)return closePanel();openId=id;
  const s=status(it), h=(it.inspections||[]).slice().sort((a,b)=>a.date<b.date?1:-1);
  openPanel(`<div class="ph"><h3>${esc(it.name)}</h3><button class="btn sm" data-act="close" aria-label="Schließen">Schließen</button></div><div class="pb">
  <div class="tag"><div class="qr">${qrSvg(it.tag||it.serial)}</div><div><b>${esc(it.category)}</b><code>${esc(it.tag||it.serial)}</code><p style="margin:8px 0 0">${s.due?'Nächste Prüfung '+fmt(s.due):esc(s.t)}</p></div></div>
  <p style="margin:16px 0 0">${pill(s)}</p>
  <div class="facts">${[['Hersteller',it.maker],['Modell',it.model],['Seriennummer',it.serial],['Charge',it.batch],['Standort',it.location],['Zugewiesen an',it.assignee],['Erstnutzung',fmt(it.firstUse)],['Lebensdauer bis',fmt(it.expiry)],['Prüfintervall',(it.interval||12)+' Monate'],['Letzte Prüfung',last(it)?fmt(last(it).date):'–']].map(([k,v])=>`<div><span>${k}</span><b>${esc(v||'–')}</b></div>`).join('')}</div>
  ${it.notes?`<p style="margin:-6px 0 20px">${esc(it.notes)}</p>`:''}
  <div class="acts">${it.retired?'':`<button class="btn pri" data-insp="${esc(it.id)}">Prüfung durchführen</button>`}<button class="btn" data-edit="${esc(it.id)}">Bearbeiten</button><button class="btn" data-copy="${esc(it.tag||it.serial)}">Code kopieren</button><button class="btn" data-retire="${esc(it.id)}">${it.retired?'Reaktivieren':'Ausmustern'}</button><button class="btn danger" data-del="${esc(it.id)}">Löschen</button></div>
  <h3 style="font-size:20px;margin-bottom:14px">Prüfhistorie</h3>
  ${h.length?`<ul class="hist">${h.map(x=>{const m=Object.values(x.checks||{}).filter(v=>v==='bad').length;return `<li><b class="nowrap">${fmt(x.date)}</b> <span class="pill p-${esc(x.result)}">${esc(RES[x.result]||x.result)}</span><p>${esc(x.by||'Unbekannt')}${m?' · '+m+' Mangel'+(m>1?'punkte':'punkt'):''}${x.notes?' · '+esc(x.notes):''}</p></li>`}).join('')}</ul>`:'<div class="empty">Noch keine Prüfung. Vor der ersten Nutzung prüfen.</div>'}
  </div>`);
}
function editForm(it,code){
  const n=!it;it=it||{id:uuid(),name:'',maker:'',model:'',serial:code||'',tag:code||'',batch:'',category:'Auffanggurt',location:'',assignee:'',firstUse:ds(today()),expiry:'',interval:12,notes:'',retired:false,inspections:[]};
  const F=(k,l,t='text',w='')=>`<label class="l ${w}">${l}<input id="f-${k}" type="${t}" value="${esc(it[k])}"${t==='number'?' min="1" max="60"':''}></label>`;
  openPanel(`<div class="ph"><h3>${n?'Neue Ausrüstung':'Bearbeiten'}</h3><button class="btn sm" data-act="close">Abbrechen</button></div><form class="pb" id="editf" data-id="${esc(it.id)}" data-new="${n}">
  <div class="f">${F('name','Bezeichnung *','text','w')}
  <label class="l">Kategorie<select id="f-category">${CATS.map(c=>`<option${c===it.category?' selected':''}>${c}</option>`).join('')}</select></label>
  ${F('maker','Hersteller')}${F('model','Modell')}${F('serial','Seriennummer *')}${F('tag','Etikett-Code (QR/NFC)')}${F('batch','Charge')}${F('location','Standort')}${F('assignee','Zugewiesen an')}${F('firstUse','Erstnutzung','date')}${F('expiry','Lebensdauer bis','date')}${F('interval','Prüfintervall (Monate)','number')}
  <label class="l w">Notizen<textarea id="f-notes" rows="3">${esc(it.notes)}</textarea></label></div>
  <p id="ferr" style="color:var(--bad)" hidden></p>
  <div class="acts" style="margin-top:18px"><button class="btn pri">Speichern</button></div></form>`);
  $('#f-name').focus();
}
let insp={};
function inspForm(id){
  const it=items.find(i=>i.id===id);if(!it)return;openId=id;
  insp={id,checks:Object.fromEntries(CHECKS.map((c,i)=>['c'+i,'ok'])),result:'pass'};
  const me=user?.user_metadata?.name||ls.get('pb.by')||user?.email||'';
  openPanel(`<div class="ph"><h3>Prüfung: ${esc(it.name)}</h3><button class="btn sm" data-open="${esc(id)}">Zurück</button></div><form class="pb" id="inspf">
  <p class="sub" style="margin:0 0 14px">${esc(it.serial)} · ${esc(it.category)}</p>
  <div class="f"><label class="l">Prüfdatum<input type="date" id="i-date" value="${ds(today())}" max="${ds(today())}"></label><label class="l">Sachkundige Person<input id="i-by" value="${esc(me)}" placeholder="Name"></label></div>
  <h3 style="font-size:18px;margin:22px 0 6px">Checkliste</h3>
  <div id="checks"></div>
  <h3 style="font-size:18px;margin:22px 0 0">Ergebnis</h3>
  <div class="res" id="resb"></div>
  <label class="l w">Bemerkungen<textarea id="i-notes" rows="3" placeholder="Befund, Maßnahmen …"></textarea></label>
  <div class="acts" style="margin-top:18px"><button class="btn pri">Prüfung speichern</button></div></form>`);
  drawInsp();
}
function drawInsp(){
  $('#checks').innerHTML=CHECKS.map((c,i)=>{const v=insp.checks['c'+i];return `<div class="chk"><span>${c}</span><span class="seg">${[['ok','OK'],['bad','Mangel'],['na','n. a.']].map(([k,t])=>`<button type="button" class="${k}" data-chk="c${i}" data-v="${k}" aria-pressed="${v===k}">${t}</button>`).join('')}</span></div>`}).join('');
  $('#resb').innerHTML=Object.entries(RES).map(([k,t])=>`<button type="button" class="p-${k}" data-res="${k}" aria-pressed="${insp.result===k}">${t}</button>`).join('');
}

/* ---------- Toast ---------- */
let toastT;
function toast(msg,undo){$('#tmsg').textContent=msg;const b=$('#tbtn');b.hidden=!undo;b.onclick=()=>{undo();$('#toast').classList.remove('on')};$('#toast').classList.add('on');clearTimeout(toastT);toastT=setTimeout(()=>$('#toast').classList.remove('on'),undo?7000:4000)}
function dbErr(e){
  if(!e)return 'Unbekannter Fehler.';
  if(e.code==='23505')return 'Dieser Etikett-Code ist bereits vergeben.';
  if(e.code==='42501'||/JWT|permission/i.test(e.message||''))return 'Keine Berechtigung. Bitte neu anmelden.';
  if(/fetch|network/i.test(e.message||''))return 'Keine Verbindung. Änderung nicht gespeichert.';
  return 'Speichern fehlgeschlagen: '+(e.message||e.code);
}

/* ---------- Datenbank ---------- */
async function loadAll(){
  const {data,error}=await sb.from(T_ITEMS).select('*,'+T_INSP+'(*)').order('name');
  if(error){toast('Laden fehlgeschlagen: '+dbErr(error));return}
  items=data.map(fromRow);loaded=true;render();
}
let reloadT;
function scheduleReload(){clearTimeout(reloadT);reloadT=setTimeout(loadAll,300)}
async function saveItem(it){
  const i=items.findIndex(x=>x.id===it.id);if(i<0)items.push(it);else items[i]=it;render();
  const {error}=await sb.from(T_ITEMS).upsert(toRow(it));
  if(error){toast(dbErr(error));loadAll();return false}
  return true;
}
async function addInspection(it,rec){
  const i=items.findIndex(x=>x.id===it.id);if(i>=0)items[i]={...items[i],inspections:[...(items[i].inspections||[]),rec]};render();
  const {error}=await sb.from(T_INSP).insert(inspRow(rec,it.id));
  if(error){toast(dbErr(error));loadAll();return false}
  return true;
}
async function removeItem(id){
  const it=items.find(i=>i.id===id);if(!it)return;
  items=items.filter(i=>i.id!==id);sel.delete(id);render();closePanel();
  const {error}=await sb.from(T_ITEMS).delete().eq('id',id);
  if(error){toast(dbErr(error));loadAll();return}
  toast(`„${it.name}“ gelöscht`,async()=>{
    if(await saveItem(it)&&it.inspections.length){const {error:e2}=await sb.from(T_INSP).insert(it.inspections.map(x=>inspRow(x,it.id)));if(e2)toast(dbErr(e2));loadAll()}
  });
}
async function bulkSet(ids,field,v){
  const col={location:'location',assignee:'assignee',batch:'batch',expiry:'expiry',interval:'interval_months'}[field];
  items=items.map(i=>ids.includes(i.id)?{...i,[field]:v}:i);render();
  const {error}=await sb.from(T_ITEMS).update({[col]:field==='expiry'?(v||null):v}).in('id',ids);
  if(error){toast(dbErr(error));loadAll()}else toast(ids.length+' Teile aktualisiert');
}

/* ---------- Routing & Render ---------- */
const VIEWS=['uebersicht','inventar','scannen'];
function route(v){v=VIEWS.includes(v)?v:'uebersicht';if(location.hash!=='#'+v)history.replaceState(null,'','#'+v);
  VIEWS.forEach(x=>$('#v-'+x).hidden=x!==v);document.querySelectorAll('nav a').forEach(a=>a.setAttribute('aria-current',a.dataset.v===v?'page':'false'));}
function render(){
  if(!user)return;
  renderOverview();renderInventory();renderRecent();
  $('#mode').textContent=loaded?`${items.length} Teile · angemeldet als ${user.email}`:'Daten werden geladen …';
  if(openId&&$('#ov').classList.contains('on')&&!$('#editf')&&!$('#inspf')&&!$('#vid'))showItem(openId);
}

/* ---------- Anmeldung ---------- */
let authMode='login';
function setAuthMode(m){
  authMode=m;
  const t={login:['Anmelden','Mit deinem Konto aus dem Schießbuch oder einem neuen Konto.','Anmelden'],signup:['Konto erstellen','Einmal registrieren, danach mit E-Mail und Passwort anmelden.','Registrieren'],forgot:['Passwort vergessen','Wir schicken dir einen Link zum Zurücksetzen.','Link senden'],reset:['Neues Passwort','Lege ein neues Passwort für dein Konto fest.','Passwort speichern']}[m];
  $('#authTitle').textContent=t[0];$('#authSub').textContent=t[1];$('#authBtn').textContent=t[2];
  $('#authTabs').hidden=m==='forgot'||m==='reset';
  document.querySelectorAll('#authTabs button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.tab===m));
  $('#nameRow').hidden=m!=='signup';$('#mailRow').hidden=m==='reset';$('#pwRow').hidden=m==='forgot';
  $('#a-pw').autocomplete=m==='login'?'current-password':'new-password';
  $('#forgotBtn').hidden=m!=='login';
  $('#forgotBtn').textContent='Passwort vergessen?';
  if(m==='forgot'){$('#forgotBtn').hidden=false;$('#forgotBtn').textContent='Zurück zur Anmeldung'}
  authMsg('');
}
function authMsg(t,ok){const m=$('#authMsg');m.textContent=t;m.className='msg'+(t?(ok?' ok':' err'):'')}
function authErr(e){
  const m=(e&&e.message)||'';
  if(/Invalid login credentials/i.test(m))return 'E-Mail oder Passwort ist falsch.';
  if(/Email not confirmed/i.test(m))return 'Bitte bestätige zuerst deine E-Mail-Adresse über den Link im Postfach.';
  if(/already registered|already exists/i.test(m))return 'Für diese E-Mail gibt es schon ein Konto. Bitte anmelden.';
  if(/password.*(at least|characters)|weak/i.test(m))return 'Das Passwort ist zu kurz oder zu einfach (mindestens 8 Zeichen).';
  if(/rate limit/i.test(m))return 'Zu viele Versuche. Bitte später erneut probieren.';
  if(/Signups not allowed/i.test(m))return 'Registrierung ist im Moment nicht möglich.';
  if(/failed to fetch|networkerror|load failed|network/i.test(m))return 'Keine Verbindung zum Server. Bitte Internetverbindung prüfen.';
  if(/api ?key/i.test(m))return 'Verbindung zum Server abgelehnt (Schlüssel). Bitte dem Ersteller der App melden.';
  return m||'Das hat nicht geklappt.';
}
function showAuth(){$('#boot').hidden=true;$('#app').hidden=true;$('#nav').hidden=true;$('#hx').hidden=true;$('#auth').hidden=false;$('#mode').textContent=''}
let channel=null;
function showApp(){
  $('#boot').hidden=true;$('#auth').hidden=true;$('#app').hidden=false;$('#nav').hidden=false;$('#hx').hidden=false;
  $('#who').textContent=user.user_metadata?.name||user.email;
  route(location.hash.slice(1));render();
  if(!loaded)loadAll();
  if(!channel){
    channel=sb.channel('pb-changes')
      .on('postgres_changes',{event:'*',schema:'public',table:T_ITEMS},scheduleReload)
      .on('postgres_changes',{event:'*',schema:'public',table:T_INSP},scheduleReload)
      .subscribe();
  }
}

/* ---------- Events ---------- */
document.addEventListener('click',e=>{
  const t=e.target.closest('button,[data-filter]');if(!t)return;const d=t.dataset;
  if(d.tab){setAuthMode(d.tab)}
  else if(t.id==='forgotBtn'){setAuthMode(authMode==='forgot'?'login':'forgot')}
  else if(d.open)showItem(d.open);
  else if(d.insp)inspForm(d.insp);
  else if(d.edit)editForm(items.find(i=>i.id===d.edit));
  else if(d.newcode)editForm(null,d.newcode);
  else if(d.scan)doScan(d.scan);
  else if(d.filter){filter=d.filter;sel.clear();renderInventory()}
  else if(d.copy){navigator.clipboard?.writeText(d.copy).then(()=>toast('Code kopiert'),()=>toast('Kopieren nicht möglich'))}
  else if(d.retire){const it=items.find(i=>i.id===d.retire);saveItem({...it,retired:!it.retired}).then(ok=>ok&&toast(it.retired?'Wieder aktiv':'Ausgemustert'))}
  else if(d.del){if(t.dataset.sure){removeItem(d.del)}else{t.dataset.sure='1';t.textContent='Wirklich löschen?'}}
  else if(d.chk){insp.checks[d.chk]=d.v;if(d.v==='bad'&&insp.result==='pass')insp.result='fail';drawInsp()}
  else if(d.res){insp.result=d.res;drawInsp()}
  else if(d.act==='close')closePanel();
  else if(d.act==='new')editForm(null);
  else if(d.act==='camera')startCamera();
  else if(d.act==='nfc')readNFC();
  else if(d.act==='logout'){sb.auth.signOut()}
  else if(d.act==='bulkclear'){sel.clear();renderInventory()}
  else if(d.act==='bulkset'){const f=$('#bf').value;let v=$('#bv').value.trim();
    if(f==='expiry'&&v&&!pd(v)){const m=v.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);if(!m)return toast('Datum als TT.MM.JJJJ eingeben');v=m[3]+'-'+pad(m[2])+'-'+pad(m[1])}
    if(f==='interval'){v=parseInt(v,10);if(!(v>0&&v<=60))return toast('Intervall in Monaten eingeben (1–60)')}
    bulkSet([...sel],f,v);sel.clear();$('#bv').value=''}
  else if(d.act==='csv'){const H=['Bezeichnung','Hersteller','Modell','Kategorie','Seriennummer','Etikett','Charge','Standort','Zugewiesen','Erstnutzung','Lebensdauer bis','Letzte Prüfung','Ergebnis','Prüfer','Nächste Prüfung','Status'];
    const q=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
    const rows=visible().map(i=>{const s=status(i),l=last(i);return [i.name,i.maker,i.model,i.category,i.serial,i.tag,i.batch,i.location,i.assignee,i.firstUse,i.expiry,l?.date||'',l?RES[l.result]:'',l?.by||'',s.due?ds(s.due):'',s.t].map(q).join(';')});
    const blob=new Blob(['﻿'+[H.join(';'),...rows].join('\r\n')],{type:'text/csv;charset=utf-8'});
    const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='pruefbuch-'+ds(today())+'.csv';document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},500)}
});
document.addEventListener('change',e=>{const t=e.target;
  if(t.dataset.sel){t.checked?sel.add(t.dataset.sel):sel.delete(t.dataset.sel);renderInventory()}
  else if(t.id==='selall'){visible().forEach(i=>t.checked?sel.add(i.id):sel.delete(i.id));renderInventory()}
  else if(t.id==='qrfile'&&t.files[0])readQR(t.files[0]);
});
document.addEventListener('submit',async e=>{e.preventDefault();const f=e.target;
  if(f.id==='authForm'){
    const mail=$('#a-mail').value.trim(),pw=$('#a-pw').value,btn=$('#authBtn');
    if(authMode!=='reset'&&!/^\S+@\S+\.\S+$/.test(mail))return authMsg('Bitte eine gültige E-Mail-Adresse eingeben.');
    if(authMode!=='forgot'&&pw.length<8)return authMsg('Das Passwort braucht mindestens 8 Zeichen.');
    btn.disabled=true;authMsg('');
    try{
      if(authMode==='login'){const {error}=await sb.auth.signInWithPassword({email:mail,password:pw});if(error)throw error}
      else if(authMode==='signup'){
        const name=$('#a-name').value.trim();
        const {data,error}=await sb.auth.signUp({email:mail,password:pw,options:{data:name?{name}:{},emailRedirectTo:location.origin+location.pathname}});
        if(error)throw error;
        if(data.user&&Array.isArray(data.user.identities)&&!data.user.identities.length)throw new Error('already registered');
        if(!data.session){setAuthMode('login');$('#a-mail').value=mail;authMsg('Fast geschafft: Bitte bestätige deine E-Mail-Adresse über den Link, den wir dir geschickt haben. Danach kannst du dich anmelden.',true)}
      }
      else if(authMode==='forgot'){const {error}=await sb.auth.resetPasswordForEmail(mail,{redirectTo:location.origin+location.pathname});if(error)throw error;authMsg('Wenn es ein Konto gibt, ist der Link unterwegs. Bitte Postfach prüfen.',true)}
      else if(authMode==='reset'){const {error}=await sb.auth.updateUser({password:pw});if(error)throw error;toast('Passwort geändert');const {data}=await sb.auth.getSession();if(data.session){user=data.session.user;showApp()}}
    }catch(err){authMsg(authErr(err))}
    finally{btn.disabled=false}
    return;
  }
  if(f.id==='quickscan'){doScan($('#qs').value);$('#qs').value=''}
  else if(f.id==='scanform'){doScan($('#sc').value);$('#sc').value='';$('#sc').focus()}
  else if(f.id==='editf'){const g=k=>$('#f-'+k).value.trim();
    const err=t=>{const p=$('#ferr');p.hidden=false;p.textContent=t};
    if(!g('name')||!g('serial'))return err('Bezeichnung und Seriennummer sind Pflichtfelder.');
    const tag=g('tag')||g('serial');
    const dup=items.find(i=>i.id!==f.dataset.id&&(i.tag||'').toLowerCase()===tag.toLowerCase());
    if(dup)return err(`Der Etikett-Code ist bereits „${dup.name}“ zugeordnet.`);
    const iv=parseInt(g('interval'),10)||12;if(iv<1||iv>60)return err('Prüfintervall: 1 bis 60 Monate.');
    const old=items.find(i=>i.id===f.dataset.id)||{inspections:[],retired:false};
    const it={...old,id:f.dataset.id};['name','maker','model','serial','batch','category','location','assignee','firstUse','expiry','notes'].forEach(k=>it[k]=g(k));
    it.tag=tag;it.interval=iv;
    const btn=f.querySelector('.btn.pri');btn.disabled=true;
    const ok=await saveItem(it);btn.disabled=false;
    if(ok){toast(f.dataset.new==='true'?'Ausrüstung angelegt':'Gespeichert');showItem(it.id)}}
  else if(f.id==='inspf'){const it=items.find(i=>i.id===insp.id);if(!it)return;
    const by=$('#i-by').value.trim();if(!by){$('#i-by').focus();return toast('Bitte sachkundige Person angeben')}
    ls.set('pb.by',by);
    const rec={id:uuid(),date:$('#i-date').value||ds(today()),by,result:insp.result,notes:$('#i-notes').value.trim(),checks:insp.checks};
    const btn=f.querySelector('.btn.pri');btn.disabled=true;
    const ok=await addInspection(it,rec);btn.disabled=false;
    if(ok){toast('Prüfung gespeichert: '+RES[rec.result]);showItem(it.id)}}
});
$('#q').addEventListener('input',e=>{query=e.target.value;renderInventory()});
$('#ov').addEventListener('click',e=>{if(e.target.id==='ov')closePanel()});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('#ov').classList.contains('on'))closePanel()});
addEventListener('hashchange',()=>{if(user)route(location.hash.slice(1))});
if('NDEFReader' in window)document.querySelectorAll('.nfcbtn').forEach(b=>b.hidden=false);

/* ---------- Start ---------- */
const cfg=window.PB_CONFIG||{};
if(!cfg.supabaseUrl||!cfg.supabaseAnonKey||!window.supabase){
  $('#boot').innerHTML=!window.supabase?'Die Supabase-Bibliothek konnte nicht geladen werden. Bitte Internetverbindung prüfen und neu laden.':'Die App ist noch nicht eingerichtet: In <code>config.js</code> fehlen Supabase-URL und anon key.';
}else{
  sb=window.supabase.createClient(cfg.supabaseUrl,cfg.supabaseAnonKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
  // Supabase empfiehlt, im Callback keine weiteren Aufrufe direkt abzuwarten: daher setTimeout
  sb.auth.onAuthStateChange((ev,session)=>setTimeout(()=>{
    if(ev==='PASSWORD_RECOVERY'){user=null;showAuth();setAuthMode('reset');return}
    const nu=session?.user||null;
    if(nu&&!(authMode==='reset'&&!user)){const changed=!user||user.id!==nu.id;user=nu;if(changed){loaded=false;items=[]}showApp()}
    else if(!nu){user=null;items=[];loaded=false;if(channel){sb.removeChannel(channel);channel=null}closePanel();showAuth();if(authMode==='reset')setAuthMode('login')}
  },0));
  sb.auth.getSession().then(({data})=>{if(!data.session&&!user){showAuth()}});
}
}
