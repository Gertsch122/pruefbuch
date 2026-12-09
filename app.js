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

let pendingCode=null;
try{const q=new URLSearchParams(location.search).get('teil');if(q){pendingCode=q;sessionStorage.setItem('pb.teil',q);history.replaceState(null,'',location.pathname+location.hash)}else pendingCode=sessionStorage.getItem('pb.teil')}catch(e){}
let sb=null, user=null, items=[], loaded=false, filter='alle', query='', sel=new Set(), openId=null, recent=[];

/* ---------- Datenzuordnung ---------- */
const fromRow=r=>({id:r.id,name:r.name,maker:r.maker||'',model:r.model||'',serial:r.serial,tag:r.tag,batch:r.batch||'',category:r.category||'Sonstiges',location:r.location||'',assignee:r.assignee||'',firstUse:r.first_use||'',expiry:r.expiry||'',interval:r.interval_months||12,notes:r.notes||'',retired:!!r.retired,made:r.made||'',life:r.life_years??null,manual:r.manual_url||'',
  inspections:(r[T_INSP]||[]).map(x=>({id:x.id,date:x.date,result:x.result,by:x.inspector,notes:x.notes||'',checks:x.checks||{}}))});
const toRow=it=>({id:it.id,name:it.name,maker:it.maker||'',model:it.model||'',serial:it.serial,tag:it.tag||it.serial,batch:it.batch||'',category:it.category||'Sonstiges',location:it.location||'',assignee:it.assignee||'',first_use:it.firstUse||null,expiry:it.expiry||null,interval_months:+it.interval||12,notes:it.notes||'',retired:!!it.retired,made:it.made||null,life_years:it.life??null,manual_url:it.manual||''});
const LIFE_COLS=['made','life_years','manual_url'];let lifeOk=true;
const lifeStr=v=>v===0?'unbegrenzt':v>0?String(v):'';
const lifeText=v=>v===0?'unbegrenzt (laut Hersteller)':v>0?v+' Jahre ab Herstellung':'';
function parseLife(v){v=String(v||'').trim().toLowerCase();if(!v)return null;if(/^(0|unbegr|unbeschr|kein|∞)/.test(v))return 0;const n=parseInt(v,10);return n>=1&&n<=50?n:NaN}
const addYears=(d,n)=>{const x=pd(d);if(!x)return '';x.setFullYear(x.getFullYear()+n);return ds(x)};
const safeUrl=u=>/^https?:\/\/[^\s"'<>]+$/i.test(u||'')?u:'';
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

/* ---------- Codes auswerten ---------- */
// Herstellercodes: "SERIENNUMMER.ARTIKELNUMMER" (auf Metall gelaserte Data-Matrix), GS1-Codes, Hersteller-Links
const GS=String.fromCharCode(29);
function parseGS1(g){
  const fix={'00':18,'01':14,'02':14,'11':6,'12':6,'13':6,'15':6,'16':6,'17':6,'20':2};
  const out={};let i=0;
  while(i<g.length){
    if(g[i]===GS){i++;continue}
    const a2=g.substr(i,2),a3=g.substr(i,3);
    if(fix[a2]){out[a2]=g.substr(i+2,fix[a2]);i+=2+fix[a2];continue}
    let key=null;
    if(['10','21','22','30','37'].includes(a2)||/^9\d$/.test(a2))key=a2;
    else if(['240','241','250','251','400','401'].includes(a3))key=a3;
    if(!key)break;
    let j=g.indexOf(GS,i+key.length);if(j<0)j=g.length;
    out[key]=g.slice(i+key.length,j);i=j;
  }
  return Object.keys(out).length?out:null;
}
const gsDate=v=>{if(!/^\d{6}$/.test(v||''))return '';const y=2000+ +v.slice(0,2),m=+v.slice(2,4);if(m<1||m>12)return '';const d=+v.slice(4,6)||new Date(y,m,0).getDate();return y+'-'+pad(m)+'-'+pad(d)};
const APP_URL=location.origin+location.pathname;
const appLink=it=>APP_URL+'?teil='+encodeURIComponent(it.tag||it.serial);
function linkCode(s){try{const u=new URL(s);const c=u.searchParams.get('teil');return c&&u.pathname.replace(/\/(index\.html)?$/,'')===location.pathname.replace(/\/(index\.html)?$/,'')?c:null}catch(e){return null}}
function parseCode(raw){
  let s=String(raw||'').replace(/[\r\n]+/g,' ').trim();
  const lc=/^https?:\/\//i.test(s)&&linkCode(s);if(lc)s=lc.trim();
  const o={raw:s,serial:s,ref:'',batch:'',expiry:'',mfg:'',mfgSrc:''};
  if(!s)return o;
  let g=s.replace(/^\](d2|Q3|C1|e0)/,'');
  if(/^\(\d{2,4}\)/.test(g)){let k=0;g=g.replace(/\((\d{2,4})\)/g,(m,ai)=>(k++?GS:'')+ai)}
  const f=/^01\d{14}/.test(g)?parseGS1(g):null;
  if(f&&(f['21']||f['10']||f['17']||f['11'])){
    o.serial=f['21']||f['250']||s;o.batch=f['10']||'';o.expiry=gsDate(f['17']);o.mfg=gsDate(f['11']);if(o.mfg)o.mfgSrc='Code';
    o.ref=f['240']||('GTIN '+f['01']);
  }else if(/^https?:\/\//i.test(s)){
    try{const u=new URL(s);const p=u.searchParams;const v=p.get('sn')||p.get('serial')||p.get('serialnumber')||p.get('s')||p.get('id');
      const seg=u.pathname.split('/').filter(Boolean).pop()||'';
      o.serial=v||(/^[A-Z0-9][A-Z0-9.\-]{4,30}$/i.test(seg)?seg:s);
      const m=o.serial.match(/^([A-Z0-9]{5,20})\.([A-Z0-9][A-Z0-9 \-\/]{1,30})$/i);if(m){o.serial=m[1];o.ref=m[2].trim()}
    }catch(e){}
  }else{
    const m=s.match(/^([A-Z0-9]{5,20})\.([A-Z0-9][A-Z0-9 \-\/]{1,30})$/i);
    if(m){o.serial=m[1];o.ref=m[2].trim()}
  }
  // Seriennummern im Format JJ TTT XX NNNN (Jahr, Tag im Jahr, Kürzel, laufende Nummer)
  const sm=o.serial.match(/^(\d{2})(\d{3})[A-Z]{2}\d{4}$/i);
  if(!o.mfg&&sm&&+sm[2]>=1&&+sm[2]<=366){const d=new Date(2000+ +sm[1],0,+sm[2]);if(d<=today()){o.mfg=ds(d);o.mfgSrc='Seriennummer'}}
  return o;
}
const low=v=>String(v||'').toLowerCase();

/* ---------- Scannen ---------- */
function findCode(code){
  const p=parseCode(code);if(!p.raw)return null;
  const keys=[low(p.raw),low(p.serial)];
  return items.find(i=>keys.includes(low(i.tag)))
    ||items.find(i=>keys.includes(low(i.serial)))
    ||items.find(i=>i.tag&&low(parseCode(i.tag).serial)===low(p.serial))
    ||items.find(i=>low(i.batch)===low(p.raw))||null;
}
function codeFacts(p){
  const f=[['Seriennummer',p.serial],['Artikelnummer',p.ref],['Charge',p.batch],['Hergestellt',p.mfg?fmt(p.mfg)+' (laut '+p.mfgSrc+')':''],['Ablaufdatum',p.expiry?fmt(p.expiry):'']].filter(x=>x[1]);
  return f.length>1||p.serial!==p.raw?`<div class="facts" style="margin:0 0 18px">${f.map(([k,v])=>`<div><span>${k}</span><b>${esc(v)}</b></div>`).join('')}</div>`:'';
}
function doScan(code){
  code=String(code||'').trim();if(!code)return;
  const it=findCode(code), p=parseCode(code);
  recent=[{code,id:it?.id||null},...recent.filter(r=>r.code!==code)].slice(0,6);
  if(navigator.vibrate)navigator.vibrate(60);
  route('scannen');
  const r=$('#scanres');
  if(it){const s=status(it);
    r.innerHTML=`<p class="sub" style="margin:0 0 6px;overflow-wrap:anywhere">Gefunden für <b>${esc(p.raw)}</b></p><h3 style="font-size:28px">${esc(it.name)}</h3><p style="margin:8px 0 14px">${pill(s)}</p><div class="facts" style="margin:0 0 18px"><div><span>Seriennummer</span><b>${esc(it.serial)}</b></div><div><span>Standort</span><b>${esc(it.location||'–')}</b></div><div><span>Letzte Prüfung</span><b>${last(it)?fmt(last(it).date):'–'}</b></div><div><span>Nächste Prüfung</span><b>${s.due?fmt(s.due):'–'}</b></div></div><div class="acts"><button class="btn pri" data-insp="${esc(it.id)}">Prüfung durchführen</button><button class="btn" data-open="${esc(it.id)}">Details</button></div>`;
  } else r.innerHTML=`<p class="sub" style="margin:0 0 6px">Neuer Code, noch keinem Teil zugeordnet</p><h3 style="font-size:28px;overflow-wrap:anywhere">${esc(p.serial)}</h3>${p.serial!==p.raw?`<p class="sub" style="margin:4px 0 14px;overflow-wrap:anywhere">Gelesen: ${esc(p.raw)}</p>`:'<p></p>'}${codeFacts(p)}<button class="btn pri" data-newcode="${esc(code)}">Als neue Ausrüstung anlegen</button>`;
  renderRecent();
  r.scrollIntoView({block:'nearest'});
}
function renderRecent(){
  $('#recent').innerHTML=recent.length?recent.map(r=>{const it=items.find(i=>i.id===r.id);return `<div class="row" style="grid-template-columns:minmax(0,1fr) auto"><button class="nm" data-scan="${esc(r.code)}">${esc(it?it.name:'Unbekannter Code')}<span class="meta" style="overflow-wrap:anywhere">${esc(parseCode(r.code).raw)}</span></button>${it?pill(status(it)):'<span class="pill p-ret">Neu</span>'}</div>`}).join(''):'<p class="sub" style="margin:0">Noch nichts gescannt.</p>';
}

/* ---------- Erkennung: ZXing (alle Geräte), sonst BarcodeDetector ---------- */
const ZX_OPTS={formats:['DataMatrix','QRCode','MicroQRCode','Code128','Code39','EAN13','DataBarExp','Aztec'],tryHarder:true,tryInvert:true,tryRotate:true,tryDownscale:true,maxNumberOfSymbols:1};
let zxP=null, bdet;
function zxing(){
  if(zxP)return zxP;
  if(!window.ZXingWASM)return zxP=Promise.resolve(null);
  zxP=Promise.resolve(ZXingWASM.prepareZXingModule({overrides:{locateFile:(p,prefix)=>p.endsWith('.wasm')?new URL('vendor/'+p,location.href).href:prefix+p},fireImmediately:true}))
    .then(()=>ZXingWASM).catch(()=>null);
  return zxP;
}
async function nativeDetector(){
  if(bdet!==undefined)return bdet;bdet=null;
  if('BarcodeDetector' in window){try{const f=await BarcodeDetector.getSupportedFormats();bdet=new BarcodeDetector({formats:['qr_code','data_matrix','code_128','code_39','ean_13'].filter(x=>f.includes(x))})}catch(e){bdet=null}}
  return bdet;
}
async function decode(src){ // src: ImageData oder Blob/File
  const z=await zxing();
  if(z){try{const r=await z.readBarcodes(src,ZX_OPTS);const hit=r.find(x=>x.isValid!==false&&x.text);if(hit)return hit.text}catch(e){}}
  else{const d=await nativeDetector();if(d){try{const r=await d.detect(src instanceof Blob?await createImageBitmap(src):src);if(r[0])return r[0].rawValue}catch(e){}}}
  return null;
}

/* ---------- Kamera ---------- */
let camStream=null, camLoop=0, camCb=null, torchOn=false;
async function startCamera(cb){
  camCb=cb||doScan;
  if(!navigator.mediaDevices?.getUserMedia)return toast('Kamera wird von diesem Browser nicht unterstützt.');
  $('#camov').classList.add('on');$('#camctl').innerHTML='';$('#camhint').textContent='Kamera wird gestartet …';
  zxing();
  try{camStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}},audio:false})}
  catch(e){closeCam();return toast('Kein Kamerazugriff. Bitte im Browser erlauben.')}
  if(!$('#camov').classList.contains('on')){stopCamera();return}
  const v=$('#vid');v.srcObject=camStream;await v.play().catch(()=>{});
  const track=camStream.getVideoTracks()[0];
  const caps=track.getCapabilities?track.getCapabilities():{};
  torchOn=false;
  let ctl='';
  if(caps.torch)ctl+=`<button type="button" class="btn sm" data-act="torch" aria-pressed="false">Licht an</button>`;
  if(caps.zoom&&caps.zoom.max>caps.zoom.min)ctl+=`<label class="zoom">Zoom<input type="range" id="zoom" min="${caps.zoom.min}" max="${caps.zoom.max}" step="${caps.zoom.step||0.1}" value="${track.getSettings().zoom||caps.zoom.min}"></label>`;
  $('#camctl').innerHTML=ctl;
  $('#camhint').textContent='Code in den gelben Rahmen halten, etwa 10 bis 15 cm Abstand. Bei glänzendem Metall leicht schräg halten, damit nichts spiegelt.';
  const c=document.createElement('canvas'),x=c.getContext('2d',{willReadFrequently:true});
  const id=++camLoop;let n=0;
  const tick=async()=>{
    if(id!==camLoop||!camStream)return;
    if(v.readyState>=2&&v.videoWidth){
      const W=v.videoWidth,H=v.videoHeight;let sx=0,sy=0,sw=W,sh=H,k=1;
      if(n++%3!==2){const side=Math.round(Math.min(W,H)*0.62);sw=sh=side;sx=Math.round((W-side)/2);sy=Math.round((H-side)/2)} // Bildmitte in voller Auflösung
      else k=Math.min(1,1280/Math.max(W,H)); // ganzes Bild verkleinert
      c.width=Math.round(sw*k);c.height=Math.round(sh*k);x.drawImage(v,sx,sy,sw,sh,0,0,c.width,c.height);
      const code=await decode(x.getImageData(0,0,c.width,c.height));
      if(code&&id===camLoop){const cb=camCb;closeCam();cb(code);return}
    }
    setTimeout(tick,60);
  };
  tick();
}
function stopCamera(){camLoop++;if(camStream){camStream.getTracks().forEach(t=>t.stop());camStream=null}}
function closeCam(){stopCamera();$('#camov').classList.remove('on');const v=$('#vid');if(v)v.srcObject=null}
async function toggleTorch(b){const t=camStream?.getVideoTracks()[0];if(!t)return;torchOn=!torchOn;try{await t.applyConstraints({advanced:[{torch:torchOn}]});b.setAttribute('aria-pressed',torchOn);b.textContent=torchOn?'Licht aus':'Licht an'}catch(e){torchOn=!torchOn;toast('Licht lässt sich nicht einschalten.')}}

/* NFC (nur Chrome auf Android; iPhone öffnet Chips mit Prüfbuch-Link direkt) */
let nfcReader=null,nfcAbort=null,nfcWriting=false;
async function readNFC(){
  try{
    if(nfcAbort)nfcAbort.abort();nfcAbort=new AbortController();
    nfcReader=new NDEFReader();await nfcReader.scan({signal:nfcAbort.signal});toast('NFC bereit: Chip an die Rückseite des Handys halten.');
    nfcReader.onreading=e=>{
      if(nfcWriting)return;
      let code='';
      for(const rec of e.message.records){
        if(['url','absolute-url','text'].includes(rec.recordType)){try{code=new TextDecoder(rec.encoding||'utf-8').decode(rec.data).trim()}catch(_){}}
        if(code)break;
      }
      doScan(code||e.serialNumber);
    };
    nfcReader.onreadingerror=()=>toast('NFC-Chip konnte nicht gelesen werden. Bitte erneut halten.');
  }catch(e){toast(e&&e.name==='NotAllowedError'?'NFC wurde nicht erlaubt. Bitte in den Chrome-Einstellungen freigeben.':'NFC nicht verfügbar. Ist NFC in den Handy-Einstellungen eingeschaltet?')}
}
async function writeNFC(id){
  const it=items.find(i=>i.id===id);if(!it)return;
  const link=appLink(it);
  nfcWriting=true;toast('Jetzt den Chip an die Rückseite des Handys halten …');
  try{
    const w=new NDEFReader();
    await w.write({records:[{recordType:'url',data:link}]},{overwrite:true,signal:AbortSignal.timeout?AbortSignal.timeout(30000):undefined});
    toast('NFC-Chip beschrieben. Antippen öffnet jetzt „'+it.name+'“.');
  }catch(e){
    toast(e&&e.name==='NotAllowedError'?'NFC wurde nicht erlaubt.':e&&(e.name==='AbortError'||e.name==='TimeoutError')?'Kein Chip gefunden. Bitte erneut versuchen.':'Chip konnte nicht beschrieben werden (schreibgeschützt oder zu klein?).');
  }finally{setTimeout(()=>{nfcWriting=false},1500)}
}

async function readPhoto(file){
  toast('Bild wird ausgewertet …');
  const code=await decode(file);
  $('#qrfile').value='';
  if(code){$('#toast').classList.remove('on');doScan(code)}
  else toast('Kein Code im Bild erkannt. Näher heran, scharf stellen und Spiegelungen vermeiden.');
}

/* ---------- Fotos (Supabase Storage, privater Speicher "pb-fotos") ---------- */
const T_PH='pb_photos', BUCKET='pb-fotos';
let photos=[], photoUrls={}, photosOk=true, pendFiles={edit:[],insp:[]};
const itemPhotos=id=>photos.filter(p=>p.item_id===id);
const myName=()=>user?.user_metadata?.name||user?.email||'';
async function loadPhotos(){
  const {data,error}=await sb.from(T_PH).select('*').order('created_at',{ascending:false});
  if(error){photosOk=false;photos=[];return}
  photosOk=true;photos=data;
}
async function fillThumbs(root){
  root=root||document;
  const imgs=[...root.querySelectorAll('img[data-path]')];if(!imgs.length)return;
  const need=[...new Set(imgs.map(i=>i.dataset.path).filter(p=>!photoUrls[p]))];
  if(need.length){
    const {data,error}=await sb.storage.from(BUCKET).createSignedUrls(need,3600);
    if(!error&&data)data.forEach(d=>{if(d.signedUrl)photoUrls[d.path]=d.signedUrl});
  }
  imgs.forEach(i=>{const u=photoUrls[i.dataset.path];if(u&&i.src!==u)i.src=u});
}
async function shrink(file){
  let src;
  try{src=await createImageBitmap(file,{imageOrientation:'from-image'})}
  catch(e){src=await new Promise((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=()=>rej(new Error('Bildformat wird nicht unterstützt'));i.src=URL.createObjectURL(file)})}
  const w=src.width,h=src.height,k=Math.min(1,1600/Math.max(w,h));
  const c=document.createElement('canvas');c.width=Math.round(w*k);c.height=Math.round(h*k);
  c.getContext('2d').drawImage(src,0,0,c.width,c.height);
  return await new Promise((res,rej)=>c.toBlob(b=>b?res(b):rej(new Error('Bild konnte nicht umgewandelt werden')),'image/jpeg',0.82));
}
async function uploadPhotos(files,itemId,inspId){
  if(!files.length)return 0;
  if(!photosOk){toast('Fotos sind noch nicht eingerichtet (fotos.sql in Supabase ausführen).');return 0}
  let n=0;
  for(const [i,f] of [...files].entries()){
    toast(`Foto ${i+1} von ${files.length} wird hochgeladen …`);
    try{
      const blob=await shrink(f), path=itemId+'/'+uuid()+'.jpg';
      const up=await sb.storage.from(BUCKET).upload(path,blob,{contentType:'image/jpeg',upsert:false});
      if(up.error)throw up.error;
      const row={id:uuid(),item_id:itemId,inspection_id:inspId||null,path,caption:'',created_name:myName()};
      const {error}=await sb.from(T_PH).insert(row);
      if(error){await sb.storage.from(BUCKET).remove([path]);throw error}
      photos.unshift({...row,created_at:new Date().toISOString()});photoUrls[path]=URL.createObjectURL(blob);n++;
    }catch(e){toast('Foto konnte nicht hochgeladen werden: '+(e.message||e));return n}
  }
  toast(n===1?'Foto gespeichert':n+' Fotos gespeichert');
  return n;
}
const thumb=p=>`<button type="button" class="pth" data-photo="${esc(p.id)}" aria-label="Foto öffnen"><img data-path="${esc(p.path)}" alt="${esc(p.caption||'Foto')}" loading="lazy">${p.inspection_id?'<i>Prüfung</i>':''}</button>`;
function photoSection(it){
  if(!photosOk)return `<h3 style="font-size:20px;margin:0 0 10px">Fotos</h3><p class="sub" style="margin:0 0 22px">Fotos sind noch nicht eingerichtet. Bitte einmal <code>supabase/fotos.sql</code> im Supabase SQL Editor ausführen.</p>`;
  const ph=itemPhotos(it.id);
  return `<h3 style="font-size:20px;margin:0 0 10px">Fotos${ph.length?' · '+ph.length:''}</h3><div class="pgrid">${ph.map(thumb).join('')}<label class="padd"><span>+ Foto</span><input type="file" accept="image/*" multiple data-upitem="${esc(it.id)}"></label></div>`;
}
function pendBox(kind){
  return `<div class="pgrid" id="pend-${kind}">${pendFiles[kind].map((f,i)=>`<span class="pth"><img src="${f.url}" alt=""><button type="button" class="pdel" data-pendrm="${kind}:${i}" aria-label="Foto entfernen">×</button></span>`).join('')}<label class="padd"><span>+ Foto</span><input type="file" accept="image/*" multiple data-pend="${kind}"></label></div>`;
}
function drawPend(kind){const el=$('#pend-'+kind);if(el)el.outerHTML=pendBox(kind)}
function clearPend(kind){pendFiles[kind].forEach(f=>URL.revokeObjectURL(f.url));pendFiles[kind]=[]}
function openPhoto(id){
  const p=photos.find(x=>x.id===id);if(!p)return;
  const it=items.find(i=>i.id===p.item_id), ins=it&&p.inspection_id?(it.inspections||[]).find(x=>x.id===p.inspection_id):null;
  $('#phbox').innerHTML=`<div class="ph"><h3>${esc(it?it.name:'Foto')}</h3><button class="btn sm" data-act="phclose">Schließen</button></div>
  <div class="pb"><img class="phbig" data-path="${esc(p.path)}" alt="${esc(p.caption||'Foto')}">
  <p class="sub" style="margin:10px 0 0">${[p.created_at?fmt(ds(new Date(p.created_at))):'',esc(p.created_name||''),ins?'zur Prüfung vom '+fmt(ins.date):''].filter(Boolean).join(' · ')}</p>
  <form id="phform" data-id="${esc(p.id)}" style="margin-top:14px"><label class="l">Bemerkung<span class="inrow"><input id="ph-cap" value="${esc(p.caption)}" placeholder="z. B. Abrieb am Seilende"><button class="btn sm pri">Speichern</button></span></label></form>
  <div class="acts" style="margin-top:16px"><button class="btn danger" data-phdel="${esc(p.id)}">Foto löschen</button></div></div>`;
  $('#phov').classList.add('on');fillThumbs($('#phbox'));
}
function closePhoto(){$('#phov').classList.remove('on')}
async function deletePhoto(id){
  const p=photos.find(x=>x.id===id);if(!p)return;
  closePhoto();photos=photos.filter(x=>x.id!==id);if(openId)showItem(openId);
  const {error}=await sb.from(T_PH).delete().eq('id',id);
  if(error){toast(dbErr(error));loadAll();return}
  await sb.storage.from(BUCKET).remove([p.path]);toast('Foto gelöscht');
}

/* ---------- Panel ---------- */
function openPanel(html){$('#panel').innerHTML=html;$('#ov').classList.add('on');document.body.style.overflow='hidden';const f=$('#panel').querySelector('input,button');f&&f.focus()}
function closePanel(){$('#ov').classList.remove('on');document.body.style.overflow='';openId=null}
function qrSvg(text){try{if(typeof qrcode!=='function')return '';const q=qrcode(0,'M');q.addData(text);q.make();return q.createSvgTag({cellSize:4,margin:0,scalable:true})}catch(e){return ''}}
function showItem(id){
  const it=items.find(i=>i.id===id);if(!it)return closePanel();openId=id;
  const s=status(it), h=(it.inspections||[]).slice().sort((a,b)=>a.date<b.date?1:-1);
  openPanel(`<div class="ph"><h3>${esc(it.name)}</h3><button class="btn sm" data-act="close" aria-label="Schließen">Schließen</button></div><div class="pb">
  <div class="tag"><div class="qr">${qrSvg(appLink(it))}</div><div><b>${esc(it.category)}</b><code>${esc(it.tag||it.serial)}</code><p style="margin:8px 0 0">${s.due?'Nächste Prüfung '+fmt(s.due):esc(s.t)}</p></div></div>
  <p style="margin:16px 0 0">${pill(s)}</p>
  <div class="facts">${[['Hersteller',it.maker],['Modell',it.model],['Seriennummer',it.serial],['Charge',it.batch],['Standort',it.location],['Zugewiesen an',it.assignee],['Erstnutzung',fmt(it.firstUse)],['Herstelldatum',it.made?fmt(it.made):''],['Lebensdauer',lifeText(it.life)],['Lebensdauer bis',it.expiry?fmt(it.expiry):it.life===0?'unbegrenzt':''],['Prüfintervall',(it.interval||12)+' Monate'],['Letzte Prüfung',last(it)?fmt(last(it).date):'–']].map(([k,v])=>`<div><span>${k}</span><b>${esc(v||'–')}</b></div>`).join('')}</div>
  ${it.notes?`<p style="margin:-6px 0 20px">${esc(it.notes)}</p>`:''}
  <div class="acts">${it.retired?'':`<button class="btn pri" data-insp="${esc(it.id)}">Prüfung durchführen</button>`}<button class="btn" data-edit="${esc(it.id)}">Bearbeiten</button>${safeUrl(it.manual)?`<a class="btn" href="${esc(it.manual)}" target="_blank" rel="noopener">Gebrauchsanleitung</a>`:''}<button class="btn" data-dup="${esc(it.id)}">Weiteres gleiches Teil</button><button class="btn" data-copy="${esc(appLink(it))}" data-copymsg="Link kopiert">Link kopieren</button>${'NDEFReader' in window?`<button class="btn" data-nfcw="${esc(it.id)}">NFC-Chip beschreiben</button>`:''}<button class="btn" data-retire="${esc(it.id)}">${it.retired?'Reaktivieren':'Ausmustern'}</button><button class="btn danger" data-del="${esc(it.id)}">Löschen</button></div>
  ${photoSection(it)}
  <details class="nfchelp"><summary>NFC-Chip oder QR-Etikett für dieses Teil</summary>
  <p>Der QR-Code oben und ein NFC-Chip mit diesem Link öffnen das Teil direkt im Prüfbuch, auch mit der normalen Handykamera oder beim iPhone ohne Knopf.</p>
  <p class="lnk">${esc(appLink(it))}</p>
  <p>${'NDEFReader' in window?'<b>Android:</b> „NFC-Chip beschreiben“ antippen und den Chip an die Rückseite halten.':'<b>iPhone:</b> „Link kopieren“, dann in der kostenlosen App <i>NFC Tools</i>: Schreiben → Datensatz hinzufügen → URL/URI → Link einfügen → Schreiben, Chip ans Handy halten.'}</p>
  <p>Für Metallteile „On-Metal“-Chips (NTAG213/215/216) verwenden.</p><p><a href="nfc.html">Ausführliche NFC-Anleitung öffnen →</a></p></details>
  <h3 style="font-size:20px;margin-bottom:14px">Prüfhistorie</h3>
  ${h.length?`<ul class="hist">${h.map(x=>{const m=Object.values(x.checks||{}).filter(v=>v==='bad').length;return `<li><b class="nowrap">${fmt(x.date)}</b> <span class="pill p-${esc(x.result)}">${esc(RES[x.result]||x.result)}</span><p>${esc(x.by||'Unbekannt')}${m?' · '+m+' Mangel'+(m>1?'punkte':'punkt'):''}${x.notes?' · '+esc(x.notes):''}</p>${(()=>{const ph=photos.filter(q=>q.inspection_id===x.id);return ph.length?`<div class="pgrid sm">${ph.map(thumb).join('')}</div>`:''})()}</li>`}).join('')}</ul>`:'<div class="empty">Noch keine Prüfung. Vor der ersten Nutzung prüfen.</div>'}
  </div>`);
  fillThumbs($('#panel'));
}
function editForm(it,code,tpl){
  clearPend('edit');
  const n=!it,pc=parseCode(code||'');it=it||{id:uuid(),name:'',maker:'',model:pc.ref,serial:pc.serial,tag:pc.raw,batch:pc.batch,category:'',location:'',assignee:'',firstUse:ds(today()),expiry:pc.expiry,interval:12,notes:'',retired:false,made:pc.mfg,life:null,manual:'',inspections:[]};
  if(n&&tpl)['name','maker','model','category','location','assignee','batch','interval','life','manual'].forEach(k=>it[k]=tpl[k]);
  const F=(k,l,t='text',w='')=>`<label class="l ${w}">${l}${SUG.includes(k)?`<span class="sugw"><input id="f-${k}" type="text" value="${esc(it[k])}" data-sug="${k}" autocomplete="off"${k==='category'?' placeholder="z. B. Karabiner"':''}></span>`:`<input id="f-${k}" type="${t}" value="${esc(it[k])}"${t==='number'?' min="1" max="60"':''}>`}</label>`;
  openPanel(`<div class="ph"><h3>${n?'Neue Ausrüstung':'Bearbeiten'}</h3><button class="btn sm" data-act="close">Abbrechen</button></div><form class="pb" id="editf" data-id="${esc(it.id)}" data-new="${n}">
  <div class="f">${F('name','Bezeichnung *','text','w')}
  ${F('category','Kategorie')}
  ${F('maker','Hersteller')}${F('model','Modell / Artikelnummer')}${F('serial','Seriennummer *')}<label class="l">Etikett-Code (QR/Data-Matrix/NFC)<span class="inrow"><input id="f-tag" type="text" value="${esc(it.tag)}"><button type="button" class="btn sm" data-act="formscan">Scannen</button></span></label>${F('batch','Charge')}${F('location','Standort')}${F('assignee','Zugewiesen an')}${F('firstUse','Erstnutzung','date')}<label class="l">Herstelldatum<input id="f-made" type="date" value="${esc(it.made)}"><small class="hint" id="f-madehint">${n&&pc.mfg&&it.made===pc.mfg?'Aus '+esc(pc.mfgSrc)+' gelesen, bitte prüfen':'Steht meist auf dem Etikett'}</small></label>
  <label class="l">Lebensdauer (Jahre ab Herstellung)<span class="sugw"><input id="f-life" type="text" inputmode="text" value="${esc(lifeStr(it.life))}" data-sug="life" autocomplete="off" placeholder="z. B. 10 oder unbegrenzt"></span></label>
  <label class="l">Lebensdauer bis<input id="f-expiry" type="date" value="${esc(it.expiry)}"><small class="hint" id="f-exphint">&nbsp;</small></label>${F('interval','Prüfintervall (Monate)','number')}
  <label class="l w">Gebrauchsanleitung / Herstellerseite (Link)<input id="f-manual" type="text" inputmode="url" autocapitalize="off" spellcheck="false" value="${esc(it.manual)}" placeholder="https://…" autocomplete="off"></label>
  ${lifeOk?'':'<p class="hint w" style="grid-column:1/-1">Hinweis: Herstelldatum, Lebensdauer und Anleitung werden erst gespeichert, wenn lebensdauer.sql in Supabase ausgeführt wurde.</p>'}
  <label class="l w">Notizen<textarea id="f-notes" rows="3">${esc(it.notes)}</textarea></label></div>
  <p class="l" style="margin:16px 0 6px;font-weight:600;font-size:14px">Fotos${n?'':' hinzufügen'}</p>${pendBox('edit')}
  <p id="ferr" style="color:var(--bad)" hidden></p>
  <div class="acts" style="margin-top:18px"><button class="btn pri">Speichern</button></div></form>`);
  $('#editf').dataset.ivauto=n&&!tpl?'1':'';
  {const L=it.life;$('#editf').dataset.expauto=!it.expiry||(it.made&&L>0&&addYears(it.made,L)===it.expiry)?'1':'';recalcExpiry(true)}
  if(n&&tpl){$('#f-serial').focus();return}
  if(n&&it.model)applyTemplate('model',it.model,true);
  $('#f-name').focus();
}
/* ---- Vorschläge aus bestehenden Einträgen ---- */
const SUG=['name','maker','model','category','location','assignee','batch'];
function sugVals(k){const m=new Map();
  items.forEach(i=>{const v=(k==='life'?lifeStr(i.life):String(i[k]||'')).trim();if(!v)return;const key=v.toLowerCase(),e=m.get(key);if(e)e.n++;else m.set(key,{v,n:1})});
  if(k==='life')['unbegrenzt','10','5','7','8','12','15'].forEach(v=>{if(!m.has(v))m.set(v,{v,n:0})});
  if(k==='category')CATS.forEach(v=>{if(!m.has(v.toLowerCase()))m.set(v.toLowerCase(),{v,n:0})});
  return [...m.values()].sort((a,b)=>b.n-a.n||a.v.localeCompare(b.v,'de')).map(x=>x.v)}
let sugBox=null;
function hideSug(){sugBox?.remove();sugBox=null}
function showSug(inp){hideSug();const k=inp.dataset.sug;if(!k)return;const q=inp.value.trim().toLowerCase();let vals=sugVals(k);
  if(q){const a=vals.filter(v=>v.toLowerCase().startsWith(q)),b=vals.filter(v=>!v.toLowerCase().startsWith(q)&&v.toLowerCase().includes(q));vals=[...a,...b]}
  vals=vals.filter(v=>v.toLowerCase()!==q).slice(0,8);if(!vals.length)return;
  sugBox=document.createElement('div');sugBox.className='sug';sugBox.setAttribute('role','listbox');
  sugBox.innerHTML=vals.map(v=>`<button type="button" role="option" tabindex="-1" data-sugv="${esc(v)}">${esc(v)}</button>`).join('');
  sugBox.addEventListener('mousedown',e=>e.preventDefault());
  inp.parentNode.appendChild(sugBox)}
function pickSug(btn){const inp=btn.closest('.sugw')?.querySelector('input');if(!inp)return;inp.value=btn.dataset.sugv;hideSug();
  if(inp.id==='f-name'||inp.id==='f-model')applyTemplate(inp.id.slice(2),inp.value);
  if(inp.id==='f-life')recalcExpiry();
  inp.focus()}
/* Lebensdauer bis = Herstelldatum + Jahre (nur solange nicht von Hand eingetragen) */
function recalcExpiry(init){const f=$('#editf');if(!f)return;const h=$('#f-exphint'),made=$('#f-made').value,L=parseLife($('#f-life').value);
  if(f.dataset.expauto==='1'){if(L===0)$('#f-expiry').value='';else if(made&&L>0)$('#f-expiry').value=addYears(made,L)}
  const auto=f.dataset.expauto==='1';
  h.textContent=!auto?'Von Hand eingetragen':L===0?'Keine feste Lebensdauer':L>0&&made?'Berechnet: Herstellung + '+L+' Jahre':L>0?'Herstelldatum fehlt noch':'Wird automatisch berechnet'}
/* gleiche Bezeichnung oder Artikelnummer wie ein bestehendes Teil: leere Felder übernehmen */
function applyTemplate(k,v,quiet){const f=$('#editf');if(!f||!v)return;const lv=v.trim().toLowerCase();
  const src=[...items].reverse().find(i=>i.id!==f.dataset.id&&String(i[k]||'').trim().toLowerCase()===lv);if(!src)return;
  const done=[];['name','maker','model','category','manual'].forEach(x=>{const el=$('#f-'+x);if(el&&!el.value.trim()&&src[x]){el.value=src[x];done.push(x)}});
  if(!$('#f-life').value.trim()&&src.life!=null){$('#f-life').value=lifeStr(src.life);done.push('life');recalcExpiry()}
  if(f.dataset.ivauto==='1'&&src.interval&&+$('#f-interval').value!==+src.interval){$('#f-interval').value=src.interval;done.push('interval')}
  if(done.length)toast((quiet?'Bekannte Artikelnummer: ':'')+'Angaben von „'+src.name+'“ übernommen')}
let insp={};
function inspForm(id){
  const it=items.find(i=>i.id===id);if(!it)return;openId=id;
  clearPend('insp');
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
  <p style="margin:16px 0 6px;font-weight:600;font-size:14px">Fotos (z. B. von Mängeln)</p>${pendBox('insp')}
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
  const [{data,error}]=await Promise.all([sb.from(T_ITEMS).select('*,'+T_INSP+'(*)').order('name'),loadPhotos()]);
  if(error){toast('Laden fehlgeschlagen: '+dbErr(error));return}
  if(data.length)lifeOk='made' in data[0];
  items=data.map(fromRow);loaded=true;render();
  if(pendingCode){const c=pendingCode;pendingCode=null;try{sessionStorage.removeItem('pb.teil')}catch(e){}doScan(c);const it=findCode(c);if(it)showItem(it.id)}
}
let reloadT;
function scheduleReload(){clearTimeout(reloadT);reloadT=setTimeout(loadAll,300)}
async function saveItem(it){
  const i=items.findIndex(x=>x.id===it.id);if(i<0)items.push(it);else items[i]=it;render();
  let row=toRow(it);if(!lifeOk)LIFE_COLS.forEach(c=>delete row[c]);
  let {error}=await sb.from(T_ITEMS).upsert(row);
  if(error&&lifeOk&&LIFE_COLS.some(c=>(error.message||'').includes(c))){lifeOk=false;LIFE_COLS.forEach(c=>delete row[c]);({error}=await sb.from(T_ITEMS).upsert(row));if(!error)toast('Gespeichert, aber ohne Herstelldatum/Lebensdauer/Anleitung: lebensdauer.sql in Supabase ausführen.')}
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
  const ph=itemPhotos(id);
  items=items.filter(i=>i.id!==id);photos=photos.filter(p=>p.item_id!==id);sel.delete(id);render();closePanel();
  const {error}=await sb.from(T_ITEMS).delete().eq('id',id);
  if(error){toast(dbErr(error));loadAll();return}
  let undone=false;
  const purge=setTimeout(()=>{if(!undone&&ph.length)sb.storage.from(BUCKET).remove(ph.map(p=>p.path))},9000);
  toast(`„${it.name}“ gelöscht`,async()=>{
    undone=true;clearTimeout(purge);
    if(await saveItem(it)){
      if(it.inspections.length){const {error:e2}=await sb.from(T_INSP).insert(it.inspections.map(x=>inspRow(x,it.id)));if(e2)toast(dbErr(e2))}
      if(ph.length){const {error:e3}=await sb.from(T_PH).insert(ph.map(({id,item_id,inspection_id,path,caption,created_name})=>({id,item_id,inspection_id,path,caption,created_name})));if(e3)toast(dbErr(e3))}
      loadAll();
    }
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
      .on('postgres_changes',{event:'*',schema:'public',table:T_PH},scheduleReload)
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
  else if(d.dup)editForm(null,'',items.find(i=>i.id===d.dup));
  else if(d.sugv!==undefined)pickSug(t);
  else if(d.scan)doScan(d.scan);
  else if(d.filter){filter=d.filter;sel.clear();renderInventory()}
  else if(d.copy){navigator.clipboard?.writeText(d.copy).then(()=>toast(d.copymsg||'Kopiert'),()=>toast('Kopieren nicht möglich'))}
  else if(d.nfcw)writeNFC(d.nfcw);
  else if(d.photo)openPhoto(d.photo);
  else if(d.phdel){if(t.dataset.sure)deletePhoto(d.phdel);else{t.dataset.sure='1';t.textContent='Wirklich löschen?'}}
  else if(d.act==='phclose')closePhoto();
  else if(d.pendrm){const [k,i]=d.pendrm.split(':');URL.revokeObjectURL(pendFiles[k][+i].url);pendFiles[k].splice(+i,1);drawPend(k)}
  else if(d.retire){const it=items.find(i=>i.id===d.retire);saveItem({...it,retired:!it.retired}).then(ok=>ok&&toast(it.retired?'Wieder aktiv':'Ausgemustert'))}
  else if(d.del){if(t.dataset.sure){removeItem(d.del)}else{t.dataset.sure='1';t.textContent='Wirklich löschen?'}}
  else if(d.chk){insp.checks[d.chk]=d.v;if(d.v==='bad'&&insp.result==='pass')insp.result='fail';drawInsp()}
  else if(d.res){insp.result=d.res;drawInsp()}
  else if(d.act==='close')closePanel();
  else if(d.act==='new')editForm(null);
  else if(d.act==='camera')startCamera();
  else if(d.act==='camclose')closeCam();
  else if(d.act==='torch')toggleTorch(t);
  else if(d.act==='formscan')startCamera(fillFromCode);
  else if(d.act==='nfc')readNFC();
  else if(d.act==='logout'){sb.auth.signOut()}
  else if(d.act==='bulkclear'){sel.clear();renderInventory()}
  else if(d.act==='bulkset'){const f=$('#bf').value;let v=$('#bv').value.trim();
    if(f==='expiry'&&v&&!pd(v)){const m=v.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);if(!m)return toast('Datum als TT.MM.JJJJ eingeben');v=m[3]+'-'+pad(m[2])+'-'+pad(m[1])}
    if(f==='interval'){v=parseInt(v,10);if(!(v>0&&v<=60))return toast('Intervall in Monaten eingeben (1–60)')}
    bulkSet([...sel],f,v);sel.clear();$('#bv').value=''}
  else if(d.act==='csv'){const H=['Bezeichnung','Hersteller','Modell','Kategorie','Seriennummer','Etikett','Charge','Standort','Zugewiesen','Erstnutzung','Herstelldatum','Lebensdauer (Jahre)','Lebensdauer bis','Letzte Prüfung','Ergebnis','Prüfer','Nächste Prüfung','Status','Gebrauchsanleitung'];
    const q=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
    const rows=visible().map(i=>{const s=status(i),l=last(i);return [i.name,i.maker,i.model,i.category,i.serial,i.tag,i.batch,i.location,i.assignee,i.firstUse,i.made,lifeStr(i.life),i.expiry,l?.date||'',l?RES[l.result]:'',l?.by||'',s.due?ds(s.due):'',s.t,i.manual].map(q).join(';')});
    const blob=new Blob(['﻿'+[H.join(';'),...rows].join('\r\n')],{type:'text/csv;charset=utf-8'});
    const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='pruefbuch-'+ds(today())+'.csv';document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},500)}
});
document.addEventListener('change',e=>{const t=e.target;
  if(t.dataset.sel){t.checked?sel.add(t.dataset.sel):sel.delete(t.dataset.sel);renderInventory()}
  else if(t.id==='selall'){visible().forEach(i=>t.checked?sel.add(i.id):sel.delete(i.id));renderInventory()}
  else if(t.id==='qrfile'&&t.files[0])readPhoto(t.files[0]);
  else if(t.dataset.upitem&&t.files.length){const id=t.dataset.upitem,files=[...t.files];t.value='';uploadPhotos(files,id).then(n=>{if(n&&openId===id)showItem(id)})}
  else if(t.dataset.pend&&t.files.length){const k=t.dataset.pend;[...t.files].forEach(f=>pendFiles[k].push({file:f,url:URL.createObjectURL(f)}));t.value='';drawPend(k)}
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
    it.tag=tag;it.interval=iv;if(!it.category)it.category='Sonstiges';
    it.made=g('made');it.life=parseLife(g('life'));if(Number.isNaN(it.life))return err('Lebensdauer: Anzahl Jahre (1–50) oder „unbegrenzt“ eingeben.');
    let mu=g('manual');if(mu&&!/^https?:\/\//i.test(mu))mu='https://'+mu;if(mu&&!safeUrl(mu))return err('Link zur Gebrauchsanleitung ist ungültig.');it.manual=mu;
    SUG.forEach(k=>{const v=(it[k]||'').toLowerCase();if(!v)return;const m=sugVals(k).find(x=>x.toLowerCase()===v);if(m)it[k]=m});
    const btn=f.querySelector('.btn.pri');btn.disabled=true;
    const ok=await saveItem(it);
    if(ok){toast(!lifeOk&&(it.made||it.life!=null||it.manual)?'Gespeichert, aber ohne Herstelldatum, Lebensdauer und Anleitung: dafür lebensdauer.sql in Supabase ausführen.':f.dataset.new==='true'?'Ausrüstung angelegt':'Gespeichert');const files=pendFiles.edit.map(x=>x.file);if(files.length)await uploadPhotos(files,it.id);clearPend('edit');showItem(it.id)}
    btn.disabled=false;}
  else if(f.id==='phform'){const id=f.dataset.id,cap=$('#ph-cap').value.trim();const p=photos.find(x=>x.id===id);if(!p)return;p.caption=cap;
    const {error}=await sb.from(T_PH).update({caption:cap}).eq('id',id);toast(error?dbErr(error):'Bemerkung gespeichert');if(openId)showItem(openId);return}
  else if(f.id==='inspf'){const it=items.find(i=>i.id===insp.id);if(!it)return;
    const by=$('#i-by').value.trim();if(!by){$('#i-by').focus();return toast('Bitte sachkundige Person angeben')}
    ls.set('pb.by',by);
    const rec={id:uuid(),date:$('#i-date').value||ds(today()),by,result:insp.result,notes:$('#i-notes').value.trim(),checks:insp.checks};
    const btn=f.querySelector('.btn.pri');btn.disabled=true;
    const ok=await addInspection(it,rec);
    if(ok){toast('Prüfung gespeichert: '+RES[rec.result]);const files=pendFiles.insp.map(x=>x.file);if(files.length)await uploadPhotos(files,it.id,rec.id);clearPend('insp');showItem(it.id)}
    btn.disabled=false;}
});
$('#q').addEventListener('input',e=>{query=e.target.value;renderInventory()});
$('#ov').addEventListener('click',e=>{if(e.target.id==='ov')closePanel()});
document.addEventListener('keydown',e=>{if(e.key!=='Escape')return;if($('#phov').classList.contains('on'))closePhoto();else if($('#camov').classList.contains('on'))closeCam();else if($('#ov').classList.contains('on'))closePanel()});
document.addEventListener('focusin',e=>{const t=e.target;if(t.dataset&&t.dataset.sug)showSug(t);else if(!t.closest||!t.closest('.sug'))hideSug()});
document.addEventListener('input',e=>{if(e.target.dataset.sug)showSug(e.target)});
document.addEventListener('keydown',e=>{if(!sugBox)return;const inp=e.target;
  if(e.key==='Escape'){hideSug();e.stopPropagation()}
  else if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();const bs=[...sugBox.querySelectorAll('button')],i=bs.indexOf(document.activeElement);const n=e.key==='ArrowDown'?(i<0?0:Math.min(i+1,bs.length-1)):i-1;n<0?sugBox.parentNode.querySelector('input').focus():bs[n].focus()}
  else if(e.key==='Enter'&&inp.dataset&&inp.dataset.sugv!==undefined){e.preventDefault();pickSug(inp)}},true);
document.addEventListener('pointerdown',e=>{if(sugBox&&!e.target.closest('.sugw'))hideSug()});
document.addEventListener('change',e=>{const t=e.target;if(t.id==='f-name'||t.id==='f-model')applyTemplate(t.id.slice(2),t.value);
  else if(t.id==='f-interval'&&$('#editf'))$('#editf').dataset.ivauto='';
  else if(t.id==='f-made'){$('#f-madehint').textContent='Steht meist auf dem Etikett';recalcExpiry()}
  else if(t.id==='f-life')recalcExpiry();
  else if(t.id==='f-expiry'&&$('#editf')){$('#editf').dataset.expauto=t.value?'':'1';recalcExpiry()}
  else if(t.id==='bf'){const k=t.value;$('#bv').dataset.sug=['location','assignee','batch'].includes(k)?k:''}});
document.addEventListener('input',e=>{if(e.target.id==='zoom'){const t=camStream?.getVideoTracks()[0];t&&t.applyConstraints({advanced:[{zoom:+e.target.value}]}).catch(()=>{})}});
function fillFromCode(code){
  if(!$('#editf'))return doScan(code);
  const p=parseCode(code), set=(k,v)=>{const el=$('#f-'+k);if(el&&v)el.value=v};
  set('tag',p.raw);set('serial',p.serial);
  if(!$('#f-model').value){set('model',p.ref);if(p.ref)applyTemplate('model',p.ref,true)}
  if(!$('#f-batch').value)set('batch',p.batch);
  if(!$('#f-expiry').value)set('expiry',p.expiry);
  if(p.mfg&&!$('#f-made').value){set('made',p.mfg);$('#f-madehint').textContent='Aus '+p.mfgSrc+' gelesen, bitte prüfen';recalcExpiry()}
  const dup=items.find(i=>i.id!==$('#editf').dataset.id&&findCode(code)===i);
  toast(dup?`Achtung: Dieser Code gehört schon zu „${dup.name}“.`:'Code übernommen: '+p.serial);
}
addEventListener('hashchange',()=>{if(user)route(location.hash.slice(1))});
if('NDEFReader' in window)document.querySelectorAll('.nfcbtn').forEach(b=>b.hidden=false);
else document.querySelectorAll('.nfcnote').forEach(b=>b.hidden=false);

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
