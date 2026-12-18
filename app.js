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

const CHECKS=['Kennzeichnung und Etikett lesbar','Gurtband/Seil ohne Schnitte, Abrieb, Verfärbung','Nähte vollständig, keine losen Fäden','Metallteile ohne Verformung, Risse, Korrosion','Verschlüsse und Mechanik funktionieren','Falldämpfer/Sturzindikator nicht ausgelöst'];
const RES={pass:'Bestanden',monitor:'Beobachten',fail:'Nicht bestanden'};
const T_ITEMS='pb_items', T_INSP='pb_inspections';

let pendingCode=null, pendingPlace=null;
try{const sp=new URLSearchParams(location.search),q=sp.get('teil'),o=sp.get('ort');
  if(q){pendingCode=q;sessionStorage.setItem('pb.teil',q)}else pendingCode=sessionStorage.getItem('pb.teil');
  if(o){pendingPlace=o;sessionStorage.setItem('pb.ort',o)}else pendingPlace=sessionStorage.getItem('pb.ort');
  if(q||o)history.replaceState(null,'',location.pathname+location.hash)}catch(e){}
let sb=null, user=null, items=[], loaded=false, filter='alle', query='', sel=new Set(), openId=null, recent=[];
/* Rechte, Orte, Personen */
let role='none', owners=0, setupMissing=false, places=[], people=[], team=[], levels=['Standort','Bereich / Fahrzeug','Lagerort / Fach'], placeF='', personF='';
const LV={owner:4,admin:3,issuer:3,editor:2,reader:1};
const ROLE_T={owner:'Gesamtadmin',admin:'Standortverantwortlicher',issuer:'Ausgabeberechtigter',editor:'Einsatzbeamter',reader:'Nur lesen',pending:'Wartet auf Freigabe',blocked:'Gesperrt',none:'Kein Zugang'};
const lvl=()=>LV[role]||0;
const isAdm=()=>lvl()>=3&&role!=='issuer'; // Gesamtadmin oder Standortverantwortlicher (nicht Ausgabeberechtigte)
let invites=[],invOk=false,lastInvite=null;
// Bearbeiten-Ansicht (nur Admins): Ordner anlegen, Farben, Umbenennen, Löschen … nur sichtbar, wenn eingeschaltet
// Fest nach Rolle: nur der Hauptadmin (owner) arbeitet im Bearbeitungsmodus, alle anderen im Anwendermodus. Kein Umschalten.
let editMode=false;
function applyEdit(){editMode=role==='owner';document.body.classList.toggle('edit',editMode);document.body.classList.toggle('iss',role==='issuer');const b=$('#edbtn');if(b){b.setAttribute('aria-pressed',editMode);b.textContent=editMode?'✓ Bearbeiten an':'✎ Bearbeiten'}}
const T_PL='pb_places', T_PE='pb_people', T_ROLES='pb_roles', T_SET='pb_settings', T_MV='pb_moves', T_UP='pb_user_places';

/* ---------- Datenzuordnung ---------- */
const fromRow=r=>({id:r.id,name:r.name,maker:r.maker||'',model:r.model||'',serial:r.serial,tag:r.tag,batch:r.batch||'',category:r.category||'Sonstiges',location:r.location||'',assignee:r.assignee||'',firstUse:r.first_use||'',expiry:r.expiry||'',interval:r.interval_months||12,notes:r.notes||'',retired:!!r.retired,made:r.made||'',life:r.life_years??null,lifeFrom:r.life_from==='use'?'use':'made',manual:r.manual_url||'',placeId:r.place_id||null,personId:r.person_id||null,transferId:r.transfer_id||null,image:r.image_url||'',qty:r.qty??null,catalogId:r.catalog_id||null,setId:r.set_id||null,createdAt:r.created_at||new Date().toISOString(),createdBy:r.created_by||null,sortedAt:r.sorted_at||null,
  inspections:(r[T_INSP]||[]).map(x=>({id:x.id,date:x.date,result:x.result,by:x.inspector,notes:x.notes||'',checks:x.checks||{}}))});
const toRow=it=>({id:it.id,name:it.name,maker:it.maker||'',model:it.model||'',serial:it.serial,tag:it.tag||it.serial,batch:it.batch||'',category:it.category||'Sonstiges',place_id:it.placeId||null,person_id:it.personId||null,first_use:it.firstUse||null,expiry:it.expiry||null,interval_months:+it.interval||12,notes:it.notes||'',retired:!!it.retired,made:it.made||null,life_years:it.life??null,life_from:it.lifeFrom==='use'?'use':'made',manual_url:it.manual||'',image_url:it.image||'',qty:it.qty??null,catalog_id:it.catalogId||null,set_id:it.setId||null});
const LIFE_COLS=['made','life_years','manual_url'];let lifeOk=true,qtyOk=true,lfOk=true;
let catalog=[],catOk=false,catColOk=false,sets=[],setOk=false,setColOk=false,pickCtx=null;
const catById=id=>catalog.find(c=>c.id===id)||null;
const stripCS=r=>{if(!catColOk)delete r.catalog_id;if(!setColOk)delete r.set_id;return r};
let storeY=5; // max. Lagerdauer vor Erstnutzung in Jahren (Einstellung „max_storage_years“)
// Ende der Lebensdauer: ab Herstellung, oder ab Erstnutzung (aber spätestens Herstellung + max. Lagerdauer)
function lifeEnd(made,first,L,from){
  if(!(L>0))return '';
  if(from!=='use')return made?addYears(made,L):'';
  const cap=made?addYears(made,storeY):'';let st=first&&cap?(first<cap?first:cap):(first||cap);
  return st?addYears(st,L):'';
}
const isBulk=i=>!!i&&i.qty!=null;
const sn=i=>[isBulk(i)?i.qty+' Stück':'',i.serial||(isBulk(i)?'':i.tag)].filter(Boolean).join(' · '); // ohne Seriennr.: Etikett-Code zeigen
const lifeStr=v=>v===0?'unbegrenzt':v>0?String(v):'';
const lifeText=v=>v===0?'unbegrenzt (laut Hersteller)':v>0?v+' Jahre ab Herstellung':'';
function parseLife(v){v=String(v||'').trim().toLowerCase();if(!v)return null;if(/^(0|unbegr|unbeschr|kein|∞)/.test(v))return 0;const n=parseInt(v,10);return n>=1&&n<=50?n:NaN}
// Herstelldatum nur Monat/Jahr: gespeichert als JJJJ-MM-01, angezeigt als MM/JJJJ
const fmtMon=s=>{const m=String(s||'').match(/^(\d{4})-(\d{2})/);return m?m[2]+'/'+m[1]:''};
function parseMon(v){v=String(v||'').trim();if(!v)return '';let y,mo,m=v.match(/^(\d{4})-(\d{1,2})(?:-\d{1,2})?$/);if(m){y=+m[1];mo=+m[2]}else if((m=v.match(/^(\d{1,2})\s*[\/.\- ]\s*(\d{2}|\d{4})$/))){mo=+m[1];y=+m[2];if(y<100)y+=2000}else return null;
  if(mo<1||mo>12||y<1950||y>2100)return null;return y+'-'+String(mo).padStart(2,'0')+'-01'}
const addYears=(d,n)=>{const x=pd(d);if(!x)return '';x.setFullYear(x.getFullYear()+n);return ds(x)};
const safeUrl=u=>/^https?:\/\/[^\s"'<>]+$/i.test(u||'')?u:'';
/* ---------- Orte und Personen ---------- */
const maxDepth=()=>30; // beliebig viele Ebenen (Sicherheitsgrenze wie in der Datenbank)
const levelName=i=>String(levels[i]||'').trim()||('Ebene '+(i+1));
const placeById=id=>places.find(p=>p.id===id)||null;
// Reihenfolge der Standorte (Einstellung „place_order“: Liste von Ort-IDs). Ohne Einstellung: HQ, Wien, Graz, Linz, Innsbruck, dann alphabetisch
let siteTpl=['Beamte','Einsatzfahrzeuge','Seiltechnikturm','Lager']; // Standard-Ordner für jeden neuen Standort (Einstellung „site_template“)
async function addTplFolders(pid){ // fehlende Standard-Ordner im Standort ergänzen (Ebene für Ebene, wie createPlaces)
  const have=new Set(kids(pid).map(x=>low(x.name))),rows=siteTpl.filter(n=>!have.has(low(n))).map(name=>({id:uuid(),parent_id:pid,name}));
  if(!rows.length)return 0;const {error}=await sb.from(T_PL).insert(rows);if(error){toast(dbErr(error));return -1}
  places.push(...rows);return rows.length}
let placeOrder=null,ordOpen=false;document.addEventListener('toggle',e=>{if(e.target.classList?.contains('ordbox'))ordOpen=e.target.open},true);// feste Reihenfolge der Standorte auf oberster Ebene (Startseite 2 Spalten: HQ Wien / Graz Klagenfurt / Linz Salzburg / Innsbruck Gisingen)
const ORDER0=['hq','haiku','wien','graz','klagenfurt','linz','salzburg','innsbruck','gisingen','giesingen'];
const fixedTop=p=>!!p&&!p.parent_id&&ORDER0.includes(low(p.name.trim()));
const pRank=p=>{if(fixedTop(p))return ORDER0.indexOf(low(p.name.trim()))-100;if(placeOrder){const k=placeOrder.indexOf(p.id);return k<0?1e6:k}return 1e6};
const kids=pid=>places.filter(p=>(p.parent_id||null)===(pid||null)).sort((a,b)=>pRank(a)-pRank(b)||sRank(a)-sRank(b)||a.name.localeCompare(b.name,'de',{numeric:true}));
/* ---------- Feste Ordnerstruktur je Standort (gleich überall, nicht änderbar) ----------
   Standort › Beamte › 1…N › A1–A30 (Modul 1), B1–B30 (Modul 2), C…, D… und Beamte › Kost › K1–K10 · dazu Einsatzfahrzeuge, Lager, Seiltechnikturm */
const KOST='Kost',KOSTN=10; // Ordner unter Beamte (nach den Nummern) mit den Plätzen K1–K10
const BEAMTE='Beamte',OLDMOD='module'; // früher hieß „Beamte“ „Module“ und Kost lag direkt im Standort
const STR2=[BEAMTE,'Einsatzfahrzeuge','Lager','Seiltechnikturm'],STRL='ABCD',STRP=30;
const MODS={hq:4,haiku:4,wien:4,linz:3,graz:3,innsbruck:3,salzburg:2,klagenfurt:2,krumpendorf:2,gisingen:2,giesingen:2};
const KOSTX={hq:20,haiku:20}; // Standorte mit mehr Kost-Plätzen (HQ: K1–K20)
const kostCount=site=>KOSTX[low((site?.name||'').trim())]||KOSTN;
const modCount=site=>MODS[low((site?.name||'').trim())]||0;
// Modul-Ordner heißen „1. Modul“, „2. Modul“ … (früher nur „1“, „2“ …); liefert die Nummer oder 0
const modNo=name=>{const m=low(String(name||'').trim()).match(/^(\d{1,2})(\.? ?modul)?$/);return m?+m[1]:0};
const modName=n=>n+'. Modul';
const sRank=p=>{if(!p.parent_id)return 0;const q=placeById(p.parent_id);if(q&&!q.parent_id&&fixedTop(q)){const k=STR2.findIndex(n=>low(n)===low(p.name.trim()));return k<0?99:k}return 0};
// Art eines festen Ordners: 'site' | 'top2' | 'modnum' | 'kost' | 'person' | null
function fixedKind(id){
  const ch=chainOf(id),d=ch.length,nm=x=>low((x?.name||'').trim());if(!d||!fixedTop(ch[0])||!modCount(ch[0]))return null;
  if(d===1)return 'site';
  if(d===2)return STR2.some(n=>low(n)===nm(ch[1]))?'top2':null;
  if(nm(ch[1])!==low(BEAMTE))return null;
  if(d===3){if(nm(ch[2])===low(KOST))return 'kost';const n=modNo(ch[2].name);return n>=1&&n<=modCount(ch[0])?'modnum':null}
  if(d===4&&nm(ch[2])===low(KOST)){const m=nm(ch[3]).match(/^k(\d{1,2})$/);return m&&+m[1]>=1&&+m[1]<=kostCount(ch[0])?'person':null}
  if(d===4&&fixedKind(ch[2].id)==='modnum'){const L=STRL[modNo(ch[2].name)-1].toLowerCase(),m=nm(ch[3]).match(/^([a-d])(\d{1,2})$/);return m&&m[1]===L&&+m[2]>=1&&+m[2]<=STRP?'person':null}
  return null}
// In festen Ordnern dürfen keine eigenen Unterordner angelegt werden (außer unter Einsatzfahrzeuge, Lager, Seiltechnikturm)
const kidsLabel=(id,d)=>{const k=fixedKind(id);return k==='site'?'Bereiche':k==='top2'&&low(placeById(id).name.trim())===low(BEAMTE)?'Module und Kost':k==='modnum'||k==='kost'?'Personen':levelName(d)};
const lockKids=id=>{const k=fixedKind(id);return k==='site'||k==='modnum'||k==='kost'||k==='person'||(k==='top2'&&low(placeById(id).name.trim())===low(BEAMTE))};
// fehlende Ordner der festen Struktur anlegen (Ebene für Ebene); liefert Anzahl neuer Ordner
async function buildStructure(siteId){
  const site=placeById(siteId),N=modCount(site);if(!site||!N)return 0;let made=0;
  const ensure=async(pid,names)=>{const have=new Map(places.filter(x=>x.parent_id===pid).map(x=>[low(x.name.trim()),x]));
    let rows=names.filter(n=>!have.has(low(n))).map(name=>({id:uuid(),parent_id:pid,name}));
    if(rows.length){let {error}=await sb.from(T_PL).insert(rows);
      if(error&&error.code==='23505'){const r=await sb.from(T_PL).select('*').eq('parent_id',pid);if(r.error)throw error;for(const x of r.data||[]){if(!places.some(y=>y.id===x.id))places.push(x);have.set(low(x.name.trim()),places.find(y=>y.id===x.id))}
        rows=rows.filter(x=>!have.has(low(x.name)));error=rows.length?(await sb.from(T_PL).insert(rows)).error:null}
      if(error)throw error;places.push(...rows);made+=rows.length;rows.forEach(r=>have.set(low(r.name),r))}
    return names.map(n=>have.get(low(n)))};
  const upd=async(x,patch)=>{const {error}=await sb.from(T_PL).update(patch).eq('id',x.id);if(error)throw error;Object.assign(x,patch);made++};
  const at=(pid,n)=>places.find(x=>x.parent_id===pid&&low(x.name.trim())===n);
  // Umbau der alten Struktur: „Module“ → „Beamte“, „Kost“/„Cost“ vom Standort in „Beamte“ verschieben (Ordner, Produkte und Plätze bleiben erhalten)
  {const old=at(siteId,OLDMOD);if(old&&!at(siteId,low(BEAMTE)))await upd(old,{name:BEAMTE})}
  const [mod]=await ensure(siteId,STR2);
  for(const n of [low(KOST),'cost']){const k=at(siteId,n);if(k&&!at(mod.id,low(KOST)))await upd(k,{parent_id:mod.id,name:KOST})}
  for(const x of places.filter(x=>x.parent_id===mod.id)){const n=modNo(x.name);if(n>=1&&n<=N&&x.name.trim()!==modName(n)&&!at(mod.id,low(modName(n))))await upd(x,{name:modName(n)})} // „1“ → „1. Modul“
  const nums=await ensure(mod.id,Array.from({length:N},(_,i)=>modName(i+1)));
  const [kost]=await ensure(mod.id,[KOST]);
  await ensure(kost.id,Array.from({length:kostCount(site)},(_,k)=>'K'+(k+1)));
  for(let i=0;i<N;i++)await ensure(nums[i].id,Array.from({length:STRP},(_,k)=>STRL[i]+(k+1)));
  return made}
let autoBuilt=false;
async function buildAllStructures(btn){
  autoBuilt=true;if(btn){btn.disabled=true;btn.textContent='Wird angelegt …'}
  let n=0;try{for(const s of places.filter(x=>!x.parent_id&&fixedTop(x)&&modCount(x)))n+=await buildStructure(s.id)}catch(e){toast(dbErr(e));await loadAll();render();return}
  toast(n?n+' Ordner angelegt':'Alle Standorte haben die vollständige Struktur.');render()}
const structMissing=site=>{const N=modCount(site);if(!N)return false;const k=kids(site.id),mod=k.find(x=>low(x.name.trim())===low(BEAMTE));
  if(STR2.some(n=>!k.some(x=>low(x.name.trim())===low(n)))||!mod)return true;
  if(k.some(x=>[OLDMOD,low(KOST),'cost'].includes(low(x.name.trim()))))return true;
  const ko=kids(mod.id).find(x=>low(x.name.trim())===low(KOST));if(!ko||kids(ko.id).filter(x=>fixedKind(x.id)==='person').length<kostCount(site))return true;
  for(let i=1;i<=N;i++){const m=kids(mod.id).find(x=>x.name.trim()===modName(i));if(!m||kids(m.id).length<STRP)return true}return false};
// Plätze (A1–D30 in den Modulen, K1–K10 in Kost) eines Standorts, gruppiert für Auswahllisten
function slotGroups(siteId){
  const site=placeById(siteId);if(!site)return [];const k=kids(siteId),out=[];
  const mod=k.find(x=>low(x.name.trim())===low(BEAMTE));
  if(mod)kids(mod.id).filter(m=>fixedKind(m.id)==='modnum').forEach(m=>out.push({label:modName(modNo(m.name)),slots:kids(m.id).filter(x=>fixedKind(x.id)==='person')}));
  const ko=mod&&kids(mod.id).find(x=>low(x.name.trim())===low(KOST));if(ko)out.push({label:KOST,slots:kids(ko.id).filter(x=>fixedKind(x.id)==='person')});
  return out.filter(g=>g.slots.length)}
const slotSites=()=>kids(null).filter(p=>fixedTop(p)&&modCount(p));
const slotName=id=>{const p=placeById(id);if(!p)return '';const ch=chainOf(id);return ch[0].name+' · '+p.name};
function slotOptions(siteId,cur){const sites=siteId?[placeById(siteId)].filter(Boolean):slotSites();
  return `<option value="">– kein Platz –</option>`+sites.map(s=>slotGroups(s.id).map(g=>`<optgroup label="${esc((sites.length>1?s.name+' · ':'')+g.label)}">${g.slots.map(x=>`<option value="${esc(x.id)}"${x.id===cur?' selected':''}>${esc(x.name)}</option>`).join('')}</optgroup>`).join('')).join('')}
async function moveOrder(id,dir){
  const p=placeById(id);if(!p)return;if(fixedTop(p))return toast('Die Reihenfolge der Standorte ist fest eingestellt.');const sib=kids(p.parent_id||null),i=sib.findIndex(x=>x.id===id),j=i+dir;if(j<0||j>=sib.length)return;
  [sib[i],sib[j]]=[sib[j],sib[i]];
  // alle Ebenen behalten ihre bisherige Reihenfolge, diese Geschwister werden neu eingetragen
  const keep=(placeOrder||[]).filter(x=>!sib.some(s0=>s0.id===x)),tops=placeOrder?null:kids(null).map(x=>x.id);
  const nv=[...(tops&&p.parent_id?tops:[]),...keep,...sib.map(x=>x.id)].filter((x,k,a)=>a.indexOf(x)===k);
  const {error}=await sb.from(T_SET).upsert({key:'place_order',value:nv});if(error)return toast(dbErr(error));
  placeOrder=nv;ordTree=true;render();if($('#ov').classList.contains('on')&&$('#panel [data-ord]'))showPlace(id);
}
function chainOf(id){const c=[];let p=placeById(id),n=0;while(p&&n++<40){c.unshift(p);p=placeById(p.parent_id)}return c}
const pathText=id=>chainOf(id).map(p=>p.name).join(' › ');
function subtree(id){const out=new Set([id]);let grow=true;while(grow){grow=false;for(const p of places)if(p.parent_id&&out.has(p.parent_id)&&!out.has(p.id)){out.add(p.id);grow=true}}return out}
const personById=id=>people.find(p=>p.id===id)||null;
const personName=id=>personById(id)?.name||'';
const whereText=it=>it.personId?'Person: '+personName(it.personId)+(personById(it.personId)?.place_id&&placeById(personById(it.personId).place_id)?' · '+pathText(personById(it.personId).place_id):''):it.placeId?pathText(it.placeId):'';
// „Zuhause“ eines Produkts: sein Ort, bei persönlich zugewiesenen Produkten der Standort der Person
const homeOf=i=>i.personId?(personById(i.personId)?.place_id||null):i.placeId;
const itemsAt=id=>{const st=subtree(id);return items.filter(i=>!i.personId&&i.placeId&&st.has(i.placeId))};
const itemsOf=id=>items.filter(i=>i.personId===id);
// Produkt liegt im Ordner einer Person (z. B. Beamte › Kost › K10, Beamte › 1. Modul › A5): persönliche Ausrüstung, kein Lagerbestand
const inPersonFolder=i=>{if(!i||!i.placeId)return false;let p=placeById(i.placeId),n=0;while(p&&n++<12){if(fixedKind(p.id)==='person')return true;p=p.parent_id&&placeById(p.parent_id)}return false};
const placeLink=id=>APP_URL+'?ort='+encodeURIComponent(id);
/* Standort-Beschränkung (Hauptadmin legt fest, wer nur bestimmte Standorte sieht) */
let userPlaces=[], upOk=false;
const myPlaceIds=()=>user?userPlaces.filter(u=>u.user_id===user.id).map(u=>u.place_id).filter(placeById):[];
const limited=()=>lvl()<4&&myPlaceIds().length>0;
function allowedSet(){const s=new Set();myPlaceIds().forEach(id=>subtree(id).forEach(x=>s.add(x)));return s}
const placeAllowed=id=>!limited()||(!!id&&allowedSet().has(id));
const placeVisible=id=>{if(!limited())return true;const a=allowedSet();return a.has(id)||[...subtree(id)].some(x=>a.has(x))};
const myPlacesText=()=>myPlaceIds().map(pathText).join(', ');
let hideOthers=false; // gilt für mich: andere Standorte gar nicht sehen
let hideSet={hide:false,u:{}}; // Hauptadmin-Einstellung: Standard für Beschränkte und Abweichungen je Person
const hideFor=uid=>{const v=hideSet.u[uid];return v==='own'?true:v==='all'?false:hideSet.hide};
const placeShown=id=>!hideOthers||placeVisible(id);
// Darf ich an diesem Produkt etwas ändern? (eigener Standort, ohne Ort, oder gerade zu mir unterwegs)
const canEditItem=it=>!limited()||!it.placeId||placeAllowed(it.placeId)||(!!it.transferId&&placeAllowed(xfers.find(t=>t.id===it.transferId)?.to_place));
/* ---------- Ortsauswahl als aufklappbarer Ordnerbaum (statt langer Auswahlliste) ----------
   placePick(id, gewählt, {empty, extra:[[wert,text]], exclude:Set, all, attrs}) liefert ein verstecktes Feld + Knopf.
   Beim Auswählen bekommt das Feld den Wert und löst „change“ aus, wie ein normales <select>. */
const pkOpt={},pkOpen=new Set();let pkCur=null,pkQ='';
function pkLabel(id){const o=pkOpt[id]||{},v=$('#'+id)?.value||'';const ex=(o.extra||[]).find(x=>x[0]===v);return ex?ex[1]:v&&placeById(v)?pathText(v):o.empty||'– wählen –'}
function placePick(id,sel,o={}){pkOpt[id]=o;const v=sel||'';
  const ex=(o.extra||[]).find(x=>x[0]===v),lab=ex?ex[1]:v&&placeById(v)?pathText(v):o.empty||'– wählen –';
  return `<span class="ppk"><input type="hidden" id="${id}" value="${esc(v)}" ${o.attrs||''}><button type="button" class="ppkbtn" data-ppk="${id}"><span>${esc(lab)}</span></button></span>`}
function pkRows(pid,d){const o=pkOpt[pkCur]||{},cur=$('#'+pkCur)?.value||'';
  return kids(pid).filter(p=>!(o.exclude&&o.exclude.has(p.id))&&(o.all||placeVisible(p.id))).map(p=>{const ks=kids(p.id).filter(x=>!(o.exclude&&o.exclude.has(x.id))),open=pkOpen.has(p.id);
    return `<div class="pkrow${p.id===cur?' on':''}" style="--d:${d};--c:${placeColor(p.id)}">${ks.length?`<button type="button" class="otog" data-pktog="${esc(p.id)}" aria-expanded="${open}" aria-label="${open?'Zuklappen':'Aufklappen'}"></button>`:'<span class="otog sp"></span>'}<button type="button" class="pkv" data-pkv="${esc(p.id)}"><i class="dot"></i>${esc(p.name)}${ks.length?`<span class="meta"> · ${ks.length}</span>`:''}</button></div>`+(open?pkRows(p.id,d+1):'')}).join('')}
function pkList(){const o=pkOpt[pkCur]||{},q=low(pkQ.trim());
  const top=[['',o.empty||'– wählen –'],...(o.extra||[])].filter(x=>x[1]&&(x[0]!==''||o.empty!==null));
  if(q){const R=o.root?subtree(o.root):null;const hits=places.filter(p=>(!R||(R.has(p.id)&&p.id!==o.root))&&!(o.exclude&&o.exclude.has(p.id))&&(o.all||placeVisible(p.id))&&low(p.name).includes(q)).slice(0,100);
    return hits.length?hits.map(p=>`<div class="pkrow" style="--d:0;--c:${placeColor(p.id)}"><span class="otog sp"></span><button type="button" class="pkv" data-pkv="${esc(p.id)}"><i class="dot"></i>${esc(pathText(p.id))}</button></div>`).join(''):'<div class="empty">Kein Ordner gefunden.</div>'}
  return top.map(([v,t])=>`<div class="pkrow pkx"><span class="otog sp"></span><button type="button" class="pkv" data-pkv="${esc(v)}" data-pkx="1">${esc(t)}</button></div>`).join('')+pkRows(o.root||null,0)}
function pkOpenPicker(id){pkCur=id;pkQ='';pkOpen.clear();const v=$('#'+id)?.value;if(v&&placeById(v))chainOf(v).slice(0,-1).forEach(x=>pkOpen.add(x.id));
  let ov=$('#pkov');if(!ov){ov=document.createElement('div');ov.id='pkov';ov.className='pkov';document.body.appendChild(ov)}
  ov.innerHTML=`<div class="pkbox" role="dialog" aria-modal="true" aria-label="Ort wählen"><div class="pkhead"><b>Ort wählen</b><button type="button" class="btn sm" data-pkclose="1">Schließen</button></div><input type="search" id="pkq" placeholder="Ordner suchen …" aria-label="Ordner suchen"><div id="pklist" class="pklist">${pkList()}</div></div>`;
  ov.classList.add('on');const on=ov.querySelector('.pkrow.on');if(on)on.scrollIntoView({block:'center'})}
function pkClose(){const ov=$('#pkov');if(ov)ov.classList.remove('on');pkCur=null}
function pkChoose(v){const id=pkCur,inp=$('#'+id);if(!inp)return pkClose();inp.value=v;const b=document.querySelector(`[data-ppk="${id}"] span`);if(b)b.textContent=pkLabel(id);pkClose();inp.dispatchEvent(new Event('change',{bubbles:true}))}
document.addEventListener('click',e=>{const t=e.target.closest('[data-ppk],[data-pktog],[data-pkv],[data-pkclose],#pkov');if(!t)return;
  if(t.dataset.ppk){e.preventDefault();e.stopPropagation();return pkOpenPicker(t.dataset.ppk)}
  if(t.dataset.pktog){e.stopPropagation();pkOpen.has(t.dataset.pktog)?pkOpen.delete(t.dataset.pktog):pkOpen.add(t.dataset.pktog);$('#pklist').innerHTML=pkList();return}
  if(t.dataset.pkv!==undefined){e.stopPropagation();return pkChoose(t.dataset.pkv)}
  if(t.dataset.pkclose||t.id==='pkov'&&e.target===t){e.stopPropagation();return pkClose()}},true);
document.addEventListener('input',e=>{if(e.target.id==='pkq'){pkQ=e.target.value;$('#pklist').innerHTML=pkList()}});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('#pkov.on')){e.stopPropagation();pkClose()}},true);
function placeOptions(sel,exclude,all){ // eingerückte Liste aller Orte für <select>
  const out=[];const walk=(pid,d)=>kids(pid).forEach(p=>{if(exclude&&exclude.has(p.id))return;if(!all&&!placeVisible(p.id))return;out.push(`<option value="${esc(p.id)}"${p.id===sel?' selected':''}>${'\u00a0\u00a0\u00a0'.repeat(d)}${esc(p.name)}</option>`);walk(p.id,d+1)});
  walk(null,0);return out.join('')}
const inspRow=(x,itemId)=>({id:x.id,item_id:itemId,date:x.date,result:x.result,inspector:x.by,notes:x.notes||'',checks:x.checks||{}});

/* ---------- Status ---------- */
function last(it){const a=(it.inspections||[]).slice().sort((a,b)=>a.date<b.date?1:-1);return a[0]||null}
function status(it){
  if(it.retired)return{k:'ret',t:'Ausgemustert',due:null};
  const l=last(it);
  if(l&&l.result==='fail')return{k:'lock',t:'Gesperrt',due:null};
  const ex=pd(it.expiry);
  if(ex&&ex<today())return{k:'exp',t:'Lebensdauer abgelaufen',due:null};
  // keine Erstprüfung bei Neubeschaffung: erste Prüfung fällig nach dem Prüfintervall ab Erstnutzung
  if(!l&&!it.firstUse)return{k:'ok',t:'Einsatzbereit',due:null};
  const due=addM(l?l.date:it.firstUse,+it.interval||12), d=diff(due);
  if(d<0)return{k:'over',t:'Überfällig seit '+(-d)+(d===-1?' Tag':' Tagen'),due,d};
  if(d<=30)return{k:'soon',t:d===0?'Heute fällig':'Fällig in '+d+(d===1?' Tag':' Tagen'),due,d};
  return{k:'ok',t:'Einsatzbereit',due,d};
}
const grp=k=>k==='ok'?'ok':k==='soon'?'soon':(k==='over'||k==='new')?'over':(k==='lock'||k==='exp')?'lock':'ret';
const pill=s=>`<span class="pill p-${s.k}">${esc(s.t)}</span>`;

/* ---------- Übersicht ---------- */
/* ---------- Markierung: Produkte, die gerade nicht da sind (verliehen / unterwegs) ---------- */
let awK='',awM=new Map();
function awayMap(){const away=items.filter(i=>!i.retired&&i.transferId&&i.placeId),k=away.map(i=>i.id+i.placeId+i.transferId).join()+'|'+places.length+'|'+xfers.length;
  if(k===awK)return awM;awK=k;awM=new Map();
  for(const i of away){const kind=isTransit(i)?'t':'l';for(const c of chainOf(i.placeId)){const m=awM.get(c.id)||{l:0,t:0};m[kind]++;awM.set(c.id,m)}}return awM}
function awayBadge(id,short){const m=awayMap().get(id);if(!m)return '';
  return `<span class="away">${m.l?`<b class="aw-l" title="${m.l} verliehen">${short?'↗ '+m.l:m.l+' verliehen'}</b>`:''}${m.t?`<b class="aw-t" title="${m.t} unterwegs">${short?'→ '+m.t:m.t+' unterwegs'}</b>`:''}</span>`}
/* ---------- Ordner-Farben und einklappbarer Baum ---------- */
const PAL0=['#2f6fed','#16a34a','#f97316','#9333ea','#dc2626','#0d9488','#ca8a04','#db2777','#8b5e34','#475569']; // automatische Farben (unverändert)
const PAL=[...PAL0,'#ffd600','#facc15','#84cc16','#22c55e','#06b6d4','#0ea5e9','#1e3a8a','#6366f1','#c026d3','#f43f5e','#ff7a00','#7f1d1d','#065f46','#000000'];
const PAL_N={'#2f6fed':'Blau','#16a34a':'Grün','#f97316':'Orange','#9333ea':'Lila','#dc2626':'Rot','#0d9488':'Türkis','#ca8a04':'Senfgelb','#db2777':'Pink','#8b5e34':'Braun','#475569':'Grau',
  '#ffd600':'Knallgelb','#facc15':'Gelb','#84cc16':'Hellgrün','#22c55e':'Signalgrün','#06b6d4':'Cyan','#0ea5e9':'Himmelblau','#1e3a8a':'Dunkelblau','#6366f1':'Indigo','#c026d3':'Magenta','#f43f5e':'Rosa','#ff7a00':'Leuchtorange','#7f1d1d':'Weinrot','#065f46':'Dunkelgrün','#000000':'Schwarz'};
const colorOk=()=>!places.length||'color' in places[0];
function placeColor(id,n=0){const p=placeById(id);if(!p||n>40)return PAL[0];if(p.color)return p.color;
  const i=kids(p.parent_id).findIndex(x=>x.id===id);if(!p.parent_id)return PAL0[Math.max(0,i)%PAL0.length];
  return placeColor(p.parent_id,n+1)} // Unterordner (Beamte, Kost, K1–K10 …) haben standardmäßig die Farbe ihres Standorts
let treeOpen=new Set();try{treeOpen=new Set(JSON.parse(localStorage.getItem('pb.open')||'[]'))}catch(e){}
const saveOpen=()=>{try{localStorage.setItem('pb.open',JSON.stringify([...treeOpen]))}catch(e){}};
let treeQ='';
function treeMatch(id){const q=low(treeQ.trim());if(!q)return true;return [...subtree(id)].some(x=>low(placeById(x)?.name||'').includes(q))}
function adminTree(pid=null,d=0){
  const ks=kids(pid).filter(p=>placeShown(p.id)&&treeMatch(p.id));if(!ks.length)return '';
  return `<ul class="ptree${d?'':' root'}">${ks.map(p=>{const sub=kids(p.id).filter(x=>placeShown(x.id)),open=!!treeQ.trim()||treeOpen.has(p.id),n=itemsAt(p.id).length,hit=treeQ.trim()&&low(p.name).includes(low(treeQ.trim()));
    return `<li><div class="pnode${d?'':' top'}${hit?' hit':''}" style="--c:${placeColor(p.id)}">${sub.length?`<button class="tg" data-tog="${esc(p.id)}" aria-expanded="${open}" aria-label="${open?'Zuklappen':'Aufklappen'}"></button>`:'<span class="tg none"></span>'}<span class="pnm"><button class="nm" data-place="${esc(p.id)}">${esc(p.name)}</button><span class="pmeta">${awayBadge(p.id)}<span class="cnt">${n} Produkt${n===1?'':'e'}${sub.length&&!open?' · '+sub.length+' Ordner':''}</span></span></span>${lvl()>=3&&placeAllowed(p.id)?`<button class="padd2" data-act="addsub" data-id="${esc(p.id)}" title="Unterordner in „${esc(p.name)}“ anlegen" aria-label="Unterordner in ${esc(p.name)} anlegen">+</button>`:''}</div>${sub.length&&open?adminTree(p.id,d+1):''}</li>`}).join('')}</ul>`}
function colorBox(id){const p=placeById(id);if(!p||lvl()<3||!placeAllowed(id))return '';
  if(!colorOk())return '<p class="hint">Farben wählen geht, sobald die aktuelle mengen-standorte.sql in Supabase ausgeführt wurde.</p>';
  return `<div class="colpick"><span>Farbe</span>${PAL.map(c=>`<button class="sw" style="--c:${c}" data-setcol="${c}" data-id="${esc(id)}" aria-pressed="${p.color===c}" title="${PAL_N[c]}" aria-label="${PAL_N[c]}"></button>`).join('')}<label class="btn sm colfree${p.color&&!PAL.includes(p.color)?' on':''}" title="Beliebige Farbe wählen"${p.color&&!PAL.includes(p.color)?` style="--c:${p.color}"`:''}><i></i>Eigene …<input type="color" data-colfree="${esc(id)}" value="${p.color||'#ffd600'}"></label><button class="btn sm${p.color?'':' on'}" data-setcol="auto" data-id="${esc(id)}" aria-pressed="${!p.color}">Automatisch</button></div>`}
async function setPlaceColor(id,c){const p=placeById(id);if(!p)return;const v=c==='auto'?null:c;
  const {error}=await sb.from(T_PL).update({color:v}).eq('id',id);if(error)return toast(dbErr(error));
  p.color=v;toast(v?'Farbe: '+(PAL_N[v]||v):'Farbe automatisch');render();showPlace(id)}
/* ---------- Anordnung „Einfach“ (Vorschau): Kacheln, Ordnerbaum, Menü unten ---------- */
const isNeu=()=>document.documentElement.dataset.ui==='neu';
const ICO={scan:'<path d="M4 8V5a1 1 0 011-1h3M16 4h3a1 1 0 011 1v3M20 16v3a1 1 0 01-1 1h-3M8 20H5a1 1 0 01-1-1v-3"/><path d="M7 12h10"/>',check:'<path d="M9 11l3 3 8-8"/><path d="M20 12v7a1 1 0 01-1 1H5a1 1 0 01-1-1V5a1 1 0 011-1h11"/>',out:'<path d="M3 7h13v10H3z"/><path d="M16 10h3l2 3v4h-5"/><circle cx="7" cy="18" r="1.6"/><circle cx="18" cy="18" r="1.6"/>',list:'<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 9h8M8 13h8M8 17h5"/>',truck:'<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 19h16"/>',box:'<path d="M3 8l9-5 9 5v8l-9 5-9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>',plus:'<path d="M12 5v14M5 12h14"/>',gear:'<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>',lent:'<path d="M7 17L17 7M9 7h8v8"/>'};
const ico=k=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICO[k]}</svg>`;
function renderTiles(){
  const box=$('#tiles');if(!box)return;if(!isNeu()){box.innerHTML='';return}
  const act=items.filter(i=>!i.retired),due=act.filter(i=>status(i).k!=='ok'),bad=act.filter(i=>['over','lock','exp','new'].includes(status(i).k)).length;
  const tr=transitItems().length,cf=toConfirm().length,un=unsortedItems().length,ln=lentItems().length;
  const T=(o)=>(o.n=undefined,`<button class="tile${o.cls?' '+o.cls:''}${o.need?' '+o.need:''}" ${o.attr}>${ico(o.i)}<b>${o.t}</b><span>${o.s}</span>${o.n!==undefined?`<em class="n">${o.n}</em>`:''}</button>`);
  box.innerHTML=[
    T({cls:'pri',attr:'data-act="camera"',i:'scan',t:'Scannen',s:'Kamera öffnen und Produkt suchen'}),
    T({attr:'data-tile="due"',i:'check',t:'Prüfen',s:'Fällige Prüfungen ansehen'}),
    T({need:'need3',attr:'data-tile="ausgabe"',i:'out',t:'Ausgeben / Zurücknehmen',s:'An Standort oder Ordner (z. B. K10), zurückholen, verleihen'}),
    T({attr:'data-tile="inventar"',i:'list',t:'Inventar',s:'Alle Produkte, suchen und filtern'}),
    T({cls:cf?'alert':'',attr:'data-act="gotransit"',i:'truck',t:'Unterwegs',s:cf?cf+' zu bestätigen':tr?'Lieferungen ansehen':'Keine Lieferung offen',n:tr}),
    ln?T({attr:'data-act="golent"',i:'lent',t:'Verliehen',s:activeLoans().some(overdue)?'Rückgabe überfällig':'Verleih ansehen',n:ln}):'',
    un?T({cls:'alert',attr:'data-tile="unsorted"',i:'box',t:'Einräumen',s:'Angekommen, noch ohne Fach',n:un}):'',
    T({need:'need3',attr:'data-act="new"',i:'plus',t:'Neues Produkt',s:'Ausrüstung erfassen'}),
  ].join('');
}
function renderTree(){
  const box=$('#invtree');if(!box)return;if(!isNeu()){box.innerHTML='';return}
  const act=items.filter(i=>!i.retired);
  const cnt=id=>{const t=subtree(id);return act.filter(i=>{const h=homeOf(i);return h&&t.has(h)}).length};
  const cur=personF&&personF.startsWith('__')?personF:placeF;
  const B=(id,name,n,d,col)=>`<button class="tn${cur===id?' on':''}" data-tree="${esc(id)}" style="--d:${d}${col?';--c:'+col:''}"><span>${col?'<i class="dot"></i>':''}${esc(name)}</span>${col?awayBadge(id,true):''}<em>${n}</em></button>`;
  const selChain=new Set(placeById(placeF)?chainOf(placeF).map(x=>x.id):[]);
  const walk=(pid,d)=>kids(pid).filter(p=>placeShown(p.id)).map(p=>{const sub=kids(p.id).some(x=>placeShown(x.id)),open=treeOpen.has(p.id)||(selChain.has(p.id)&&p.id!==placeF);
    return `<div class="tnw">${sub?`<button class="tg" data-tog="${esc(p.id)}" aria-expanded="${open}" aria-label="${open?'Zuklappen':'Aufklappen'}" style="--d:${d}"></button>`:''}${B(p.id,p.name,cnt(p.id),d,placeColor(p.id))}</div>`+(sub&&open&&d<30?walk(p.id,d+1):'')}).join('');
  const ex=[['__any','Persönlich zugewiesen',act.filter(i=>i.personId||inPersonFolder(i)).length],['__transit','Unterwegs',transitItems().length],['__lent','Verliehen',lentItems().length],['__unsorted','Noch einzuräumen',unsortedItems().length],['__none','Ohne Ort',act.filter(i=>!i.placeId&&!i.personId).length]].filter(x=>x[2]);
  box.innerHTML=`<h3>Ordner</h3>${B('','Alle Orte',act.length,0)}${walk(null,0)}${ex.length?'<hr>'+ex.map(([k,t,n])=>B(k,t,n,0)).join(''):''}${lvl()>=3&&placeById(placeF)?`<button class="tn add ed" data-place="${esc(placeF)}">„${esc(placeById(placeF).name)}“ öffnen: umbenennen, löschen, Unterordner</button>`:''}${lvl()>=3?'<button class="tn add ed" data-tile="orte">+ Ordner anlegen</button>':''}`;
}
function tileGo(k){
  if(k==='due'){filter='over';placeF='';personF='';query='';const q=$('#q');if(q)q.value='';location.hash='#inventar';renderInventory()}
  else if(k==='ausgabe'){location.hash='#ausgabe'}
  else if(k==='inventar'){location.hash='#inventar'}
  else if(k==='unsorted'){personF='__unsorted';placeF='';filter='alle';location.hash='#inventar';renderInventory()}
  else if(k==='orte'){admTab='orte';location.hash='#verwaltung';renderAdmin()}
}
function compactActs(root){ // viele Knöpfe: die zwei wichtigsten zeigen, Rest unter „Weitere Aktionen“
  root.querySelectorAll('.acts:not(.placeed)').forEach(a=>{if(a.querySelector('.more'))return;
    const vis=[...a.children].filter(b=>getComputedStyle(b).display!=='none'),all=a.classList.contains('allmore');if(!vis.length||(!all&&vis.length<=3))return;
    const det=document.createElement('details');det.className='more';det.innerHTML='<summary class="btn">Weitere Aktionen</summary><div class="menu"></div>';
    vis.slice(all?0:2).forEach(b=>det.lastChild.appendChild(b));a.appendChild(det)});
}
function greetName(){const m=team.find(x=>x.user_id===user?.id);const n=(m?.name||user?.user_metadata?.name||'').trim();if(n)return n.split(/\s+/)[0];const e=(user?.email||'').split('@')[0].split(/[._-]/)[0];return e?e[0].toUpperCase()+e.slice(1):''}
// Startseite „Einfach“: Begrüßung und die Standorte als große Kacheln, ohne Zahlen
function renderSites(){
  const box=$('#sites');if(!box)return;if(!isNeu()){box.innerHTML='';return}
  const tops=kids(null).filter(p=>placeShown(p.id)),mine=new Set(limited()?myPlaceIds():[]);
  box.innerHTML=tops.length?`<h2 class="sitesh">Standorte</h2><div class="sitegrid">${tops.map(p=>`<button class="site" data-place="${esc(p.id)}" style="--c:${placeColor(p.id)}">${awayBadge(p.id)?`<span class="sitebadge">${awayBadge(p.id)}</span>`:''}<b>${esc(p.name)}</b>${mine.has(p.id)?'<span>dein Standort</span>':''}</button>`).join('')}</div>`:'';
}
function renderOverview(){
  const act=items.filter(i=>!i.retired), c={ok:0,soon:0,over:0,lock:0};
  act.forEach(i=>c[grp(status(i).k)]++);
  const n=act.length, bad=c.over+c.lock;
  renderSites();
  if(isNeu()){const nm=greetName();$('#headline').textContent=(new Date().getHours()<11?'Guten Morgen':'Servus')+(nm?', '+nm:'')+'!';
    $('#subline').innerHTML=bad?`Standort wählen oder Produkt scannen. <button class="linkbtn" data-tile="due">${bad===1?'1 Prüfung':bad+' Prüfungen'} überfällig</button>`:'Standort wählen oder Produkt scannen.';
    $('#figs').innerHTML='';$('#strip').innerHTML=''}
  else $('#headline').textContent=!n?'Noch keine Ausrüstung erfasst':bad?`${bad} von ${n} Produkten nicht einsatzbereit`:c.soon?`${c.soon} Prüfung${c.soon>1?'en':''} in den nächsten 30 Tagen`:'Alles einsatzbereit';
  if(!isNeu())$('#subline').textContent=n?`${n} aktive Produkte · ${items.length-n} ausgemustert${lentItems().length?' · '+lentItems().length+' verliehen':''}${transitItems().length?' · '+transitItems().length+' unterwegs':''}`:'Lege das erste Produkt an oder scanne ein Etikett.';
  const F=[['ok','Einsatzbereit'],['soon','Bald fällig'],['over','Überfällig / offen'],['lock','Gesperrt / abgelaufen']];
  if(!isNeu())$('#figs').innerHTML=F.map(([k,t])=>`<div class="fig"><b>${c[k]}</b><span><i class="c-${k}"></i>${t}</span></div>`).join('');
  if(!isNeu())$('#strip').innerHTML=n?F.filter(([k])=>c[k]).map(([k,t])=>`<div class="c-${k}" style="width:${c[k]/n*100}%" title="${t}: ${c[k]}"></div>`).join(''):'';
  const order={lock:0,exp:0,over:1,new:1,soon:2,ok:3};
  const due=act.map(i=>({i,s:status(i)})).filter(x=>x.s.k!=='ok').sort((a,b)=>order[a.s.k]-order[b.s.k]||(a.s.d??-999)-(b.s.d??-999));
  $('#duelist').innerHTML=due.length?due.slice(0,10).map(({i,s})=>`<div class="row"><button class="nm" data-open="${esc(i.id)}">${esc(i.name)}<span class="meta">${esc(sn(i))} · ${esc(whereText(i)||'ohne Ort')}${s.due?' · fällig '+fmt(s.due):''}</span></button>${pill(s)}${s.k==='lock'||s.k==='exp'||!canEditItem(i)?'<span></span>':`<button class="btn sm need2" data-insp="${esc(i.id)}">Prüfen</button>`}</div>`).join('')
    :`<div class="empty">${n?'Nichts fällig in den nächsten 30 Tagen.':'Noch keine Ausrüstung.'}</div>`;
  {const mini=arr=>{const v={ok:0,soon:0,over:0,lock:0};arr.forEach(i=>v[grp(status(i).k)]++);return `<div class="mini">${['ok','soon','over','lock'].filter(x=>v[x]).map(x=>`<div class="c-${x}" style="width:${v[x]/arr.length*100}%"></div>`).join('')}</div>`};
    const tops=kids(null).filter(p=>placeShown(p.id)).map(p=>({p,its:itemsAt(p.id).filter(i=>!i.retired)})),pers=act.filter(i=>i.personId),none=act.filter(i=>!i.personId&&!i.placeId);
    $('#incoming').innerHTML=(toConfirm().length?`<div class="note"><b>${toConfirm().length===1?'Eine Lieferung wartet':toConfirm().length+' Lieferungen warten'} auf deine Empfangsbestätigung.</b><button class="btn sm pri" data-act="gotransit">Ansehen</button></div>`:'')+unsortedNote()+backupNote();
    $('#byplace').innerHTML=(tops.map(({p,its})=>`<button class="cat catb" data-place="${esc(p.id)}"><div><span>${esc(p.name)}${awayBadge(p.id)}</span><span>${its.length}</span></div>${its.length?mini(its):'<div class="mini"></div>'}</button>`).join('')
      +(pers.length?`<button class="cat catb" data-act="listanyperson"><div><span>Persönlich zugewiesen</span><span>${pers.length}</span></div>${mini(pers)}</button>`:'')
      +(transitItems().length?`<button class="cat catb" data-act="gotransit"><div><span>Unterwegs${toConfirm().length?' · <b class="warn">'+toConfirm().length+' zu bestätigen</b>':''}</span><span>${transitItems().length}</span></div><div class="mini"><div class="c-new" style="width:100%"></div></div></button>`:'')
      +(lentItems().length?`<button class="cat catb" data-act="golent"><div><span>Verliehen${activeLoans().some(overdue)?' · <b class="warn">Rückgabe überfällig</b>':''}</span><span>${lentItems().length}</span></div><div class="mini"><div class="c-lent" style="width:100%"></div></div></button>`:'')
      +(none.length?`<button class="cat catb" data-act="listnoplace"><div><span>Ohne Ort</span><span>${none.length}</span></div>${mini(none)}</button>`:''))||'<p class="sub">Noch keine Orte. Admins legen sie unter „Verwaltung“ an.</p>'}
  const cats={};act.forEach(i=>{const k=i.category||'Sonstiges';(cats[k]=cats[k]||{n:0,ok:0,soon:0,over:0,lock:0}).n++;cats[k][grp(status(i).k)]++});
  $('#cats').innerHTML=Object.entries(cats).sort((a,b)=>b[1].n-a[1].n).map(([k,v])=>`<div class="cat"><div><span>${esc(k)}</span><span>${v.n}</span></div><div class="mini">${['ok','soon','over','lock'].filter(x=>v[x]).map(x=>`<div class="c-${x}" style="width:${v[x]/v.n*100}%"></div>`).join('')}</div></div>`).join('')||'<p class="sub">Keine Daten.</p>';
  renderTiles();
}

/* ---------- Inventar ---------- */
const FILTERS=[['alle','Alle aktiven'],['over','Überfällig / offen'],['soon','Bald fällig'],['lock','Gesperrt / abgelaufen'],['ok','Einsatzbereit'],['ret','Ausgemustert']];
function visible(){
  const q=query.trim().toLowerCase(),PS=placeF&&placeF!=='__none'?subtree(placeF):null;
  return items.filter(i=>{const g=grp(status(i).k);
    if(filter==='alle'?g==='ret':g!==filter)return false;
    if(placeF==='__none'){if(i.placeId||i.personId)return false}else if(PS){const h=homeOf(i);if(!h||!PS.has(h))return false}
    if(personF==='__stock'){if(!i.placeId||i.personId||i.transferId||isUnsorted(i)||inPersonFolder(i))return false}else if(personF==='__unsorted'){if(!isUnsorted(i))return false}else if(personF==='__lent'){if(!isLent(i))return false}else if(personF==='__transit'){if(!isTransit(i))return false}else if(personF==='__any'){if(!i.personId&&!inPersonFolder(i))return false}else if(personF&&i.personId!==personF)return false;
    if(catF&&low(i.category)!==low(catF))return false;
    return !q||[i.name,i.serial,i.tag,i.batch,whereText(i),lentText(i),i.category,i.maker,i.model].join(' ').toLowerCase().includes(q)})
   .sort(catSort);
}
// Sortierung nach den Kategorien des Produktkatalogs (Reihenfolge der Liste), dann nach Name und Seriennummer
const catRank=c=>{const k=String(c||'').trim().toLowerCase();return !k||k==='sonstiges'||k==='ohne kategorie'?1:0}; // alphabetisch, „Sonstiges“ zuletzt
const catSort=(a,b)=>catRank(a.category)-catRank(b.category)||low(a.category||'').localeCompare(low(b.category||''),'de')||a.name.localeCompare(b.name,'de')||String(a.serial||'').localeCompare(String(b.serial||''),'de',{numeric:true});
// Kategorien als aufklappbare Ordner (zugeklappt; bei Suche oder Auswahl offen)
const invCatOpen=new Set();
function invRowsByCat(v){const out=[];let cur=null,chunk=[],force=!!query.trim()||!!catF;const flush=()=>{if(!chunk.length)return;const n=chunk.reduce((k,i)=>k+(isBulk(i)?+i.qty||0:1),0),c=chunk[0].category||'Sonstiges',open=force||invCatOpen.has(low(c)),bad=chunk.filter(i=>['over','lock','exp'].includes(status(i).k)).length,ns=chunk.filter(i=>sel.has(i.id)).length;
  out.push(`</tbody><tbody class="catbody"><tr class="cathead"><td colspan="6"><button type="button" class="cattog" data-ctog="${esc(low(c))}" aria-expanded="${open}"><span class="oic">${FOLDER_SVG}</span><b>${esc(c)}</b><span class="meta">${n} Stück${bad?` · <i class="odot" title="Überfällig oder gesperrt"></i>${bad} offen`:''}${ns?' · '+ns+' ausgewählt':''}</span></button></td></tr></tbody><tbody class="catrows"${open?'':' hidden'}>`+invRows(chunk)+'</tbody><tbody>');chunk=[]};
  for(const i of v){const k=low(i.category||'');if(k!==cur){flush();cur=k}chunk.push(i)}flush();return out.join('')}
/* ---------- Gleiche Produkte zusammenfassen (eine Zeile mit Anzahl, aufklappbar) ---------- */
// Feste Kategorien (Suchfilter: wie viele Helme, Gurte … vorhanden sind)
let CATS=['Helme','Gurte','Abseilgeräte','Karabiner','Expressschlingen','Bandschlingen','Klemmgeräte','Seile, Leinen und Reepschnüre','Verbindungsmittel','Rucksäcke','Seilsäcke, Seiltaschen','Seilklemmen','Seilrollen mit und ohne Rücklaufsperre','Eisgeräte, Eispickel','Eisschrauben','Steigeisen','Anschlageinrichtungen','Verteilerplatten'];
const abc=l=>l.slice().sort((a,b)=>catRank(a)-catRank(b)||a.localeCompare(b,'de',{sensitivity:'base'}));
CATS=abc(CATS);const CATS0=CATS.slice(); // Standardliste; der Gesamtadmin kann sie unter Verwaltung › Katalog anpassen (Einstellung „categories“)
const catOptions=cur=>{const list=CATS.slice();if(cur&&!list.some(c=>low(c)===low(cur)))list.push(cur);return `<option value="">– Kategorie wählen –</option>`+list.map(c=>`<option${low(c)===low(cur||'')?' selected':''}>${esc(c)}</option>`).join('')};
let catF='';
const gKey=i=>i.catalogId||('n:'+low([i.name,i.maker,i.model].join('|')));
const RANK={lock:0,exp:1,over:2,new:3,soon:4,ok:5,ret:6};
const worst=list=>list.map(status).sort((a,b)=>(RANK[a.k]??9)-(RANK[b.k]??9))[0];
const openG=new Set();
document.addEventListener('toggle',e=>{const k=e.target.dataset?.gk;if(k){e.target.open?openG.add(k):openG.delete(k)}},true);
function groupList(list,loc){
  const m=new Map(),out=[];
  for(const i of list){const k=(isBulk(i)?'b:'+i.id:gKey(i))+'@'+(loc?loc(i):'');let g=m.get(k);if(!g){g={k,items:[]};m.set(k,g);out.push(g)}g.items.push(i)}
  return out;
}
const pcs=n=>n+' Stück';
function grpMeta(list){const i=list[0],bad=list.filter(x=>['over','lock','exp','new'].includes(status(x).k)).length;return [i.maker,i.model,bad?bad+' offen':''].filter(Boolean).join(' · ')||'gleiche Produkte'}
// Zeilen im Ort / bei der Person: gleiche Produkte als eine aufklappbare Zeile
function panelRows(list,rowFn,scope,flat){
  list=foldSets(list);
  if(!flat&&list.length>1)return catFold(list,scope,l=>panelRows(l,rowFn,scope,true));
  return groupList(list.slice().sort((a,b)=>a.name.localeCompare(b.name,'de')||String(a.serial).localeCompare(String(b.serial),'de',{numeric:true}))).map(g=>{
    if(g.items.length<2)return rowFn(g.items[0]);
    const i=g.items[0],k=scope+'|'+g.k;
    return `<details class="grp" data-gk="${esc(k)}"${openG.has(k)?' open':''}><summary class="row grow srow s-${grp(worst(g.items).k)}"><span class="nm"><span class="nmimg">${symHtml(itImg(i),'ithumb')}<span>${esc(i.name)}<span class="meta">${esc(grpMeta(g.items))}</span></span></span></span><span class="gright"><b class="gcnt">${pcs(g.items.length)}</b>${pill(worst(g.items))}</span></summary><div class="gsub">${g.items.map(rowFn).join('')}</div></details>`}).join('');
}
// Set als ein Artikel: der Hauptartikel (z. B. Ski) steht in Listen, die übrigen (Bindung) stehen darin
function setLead(sid){const ms=items.filter(i=>i.setId===sid&&!i.retired);if(!ms.length)return null;const st=setById(sid);
  return (st?.lead_id&&ms.find(i=>i.id===st.lead_id))||(st?.name&&ms.find(i=>low(i.name)===low(st.name.split(' + ')[0].trim())))||ms.slice().sort((a,b)=>a.name.localeCompare(b.name,'de')||String(a.id).localeCompare(String(b.id)))[0]}
const isSetSub=i=>!!(i&&i.setId&&setById(i.setId)&&setLead(i.setId)?.id!==i.id);
// Nebenartikel ausblenden, wenn ihr Hauptartikel in derselben Liste steht
function foldSets(list){const ids=new Set(list.map(i=>i.id));return list.filter(i=>!isSetSub(i)||!ids.has(setLead(i.setId).id))}
function setBadge(i){const st=i.setId&&setById(i.setId);if(!st)return '';const L=setLead(st.id);
  if(L&&L.id===i.id){const o=items.filter(x=>x.setId===st.id&&x.id!==i.id&&!x.retired);return ` · <span class="setb">🔗 mit ${esc(o.map(x=>x.name).join(', ')||'–')}</span>`}
  return ` · <span class="setb">🔗 gehört zu ${esc(L?L.name:st.name||'Set')}</span>`}
// Produkte nach Kategorie in aufklappbaren Ordnern (alphabetisch), darin alphabetisch
const pcatOpen=new Set();
document.addEventListener('toggle',e=>{const k=e.target.dataset?.pc;if(k&&!e.target.dataset.auto){e.target.open?pcatOpen.add(k):pcatOpen.delete(k)}},true);
function catFold(list,scope,body,forceOpen){
  const by=new Map();for(const i of list){const c=(i.category||'').trim()||'Sonstiges';if(!by.has(c))by.set(c,[]);by.get(c).push(i)}
  const cats=abc([...by.keys()]),one=cats.length===1;
  return cats.map(c=>{const l=by.get(c),k=scope+'|'+c,op=forceOpen||one||pcatOpen.has(k),bad=l.some(i=>['over','lock','exp'].includes(status(i).k));
    return `<details class="pcat" data-pc="${esc(k)}"${op?' open':''}${forceOpen||one?' data-auto="1"':''}><summary class="pcath">${FOLDER_SVG}<b>${esc(c)}</b><span class="cnt">${l.length}</span>${bad?'<span class="dot" title="offen"></span>':''}</summary><div class="pcatb">${body(l)}</div></details>`}).join('')}
const setById=id=>sets.find(x=>x.id===id)||null;
let invOpen=new Set();
function invRow(i,cls,hid){const s=status(i);return `<tr class="${sel.has(i.id)?'sel':''}${cls?' '+cls:''}"${hid?' hidden':''}><td data-l="Auswahl"><input type="checkbox" data-sel="${esc(i.id)}" ${sel.has(i.id)?'checked':''} aria-label="Auswählen"></td><td data-l="Ausrüstung"><span class="nmimg">${symHtml(itImg(i),'ithumb')}<span><button class="nm" data-open="${esc(i.id)}">${esc(i.name)}</button><small>${esc(sn(i))}${i.maker?' · '+esc(i.maker):''}${setBadge(i)}</small></span></span></td><td data-l="Kategorie">${esc(i.category)}</td><td data-l="Ort / Person"><span>${i.personId?`<small>Person</small>${esc(personName(i.personId))}${homeOf(i)&&placeById(homeOf(i))?`<small>${esc(pathText(homeOf(i)))}</small>`:''}`:esc(pathText(i.placeId)||'–')+(holderOf(i)?`<small>Persönlich zugewiesen: ${esc(holderOf(i).name)}</small>`:'')}${i.transferId?`<small class="warn">${esc(lentText(i))}</small>`:isUnsorted(i)?'<small class="warn">noch einzuräumen</small>':''}</span></td><td data-l="Nächste Prüfung" class="nowrap">${s.due?fmt(s.due):s.k==='new'?'vor Erstnutzung':'–'}</td><td data-l="Status">${pill(s)}${isTransit(i)?' <span class="pill p-new">Unterwegs</span>':i.transferId?' <span class="pill p-lent">Verliehen</span>':''}</td></tr>`}
function invRows(v){
  return groupList(v,i=>whereText(i)).map(g=>{
    if(g.items.length<2)return invRow(g.items[0]);
    const i=g.items[0],open=invOpen.has(g.k),n=g.items.filter(x=>sel.has(x.id)).length,s=worst(g.items),due=g.items.map(x=>status(x).due).filter(Boolean).sort((a,b)=>a-b)[0];
    return `<tr class="grow${n===g.items.length?' sel':''}"><td data-l="Auswahl"><input type="checkbox" data-gsel="${esc(g.k)}" ${n===g.items.length?'checked':''} ${n&&n<g.items.length?'data-ind="1"':''} aria-label="Alle ${g.items.length} auswählen"></td><td data-l="Ausrüstung"><span class="nmimg">${symHtml(itImg(i),'ithumb')}<span><button class="nm" data-gtog="${esc(g.k)}" aria-expanded="${open}"><span class="gar">${open?'▾':'▸'}</span> ${esc(i.name)} <b class="gcnt">${pcs(g.items.length)}</b></button><small>${esc(grpMeta(g.items))}${n?' · '+n+' ausgewählt':''}</small></span></span></td><td data-l="Kategorie">${esc(i.category)}</td><td data-l="Ort / Person"><span>${esc(whereText(i)||'–')}</span></td><td data-l="Nächste Prüfung" class="nowrap">${due?fmt(due):'–'}</td><td data-l="Status">${pill(s)}</td></tr>`+g.items.map(x=>invRow(x,'gsubrow',!open)).join('');
  }).join('');
}
/* ---------- Ordneransicht (Test): Ordnerbaum zum Aufklappen, Ordnerseite mit Produktkarten ---------- */
let invMode='list';try{const m=localStorage.getItem('pb.invmode');invMode=m==='ordner'||m==='neu'?m:'list'}catch(e){}
let ordCur=null,ordQ='',ordIQ='',ordSt='',ordSel=false;const ordTree=new Set();
const FOLDER_SVG='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4.6l2 2h8.4A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z"/></svg>';
function ordStats(id){const t=subtree(id),its=items.filter(i=>!i.retired&&!i.personId&&i.placeId&&t.has(i.placeId));
  return {n:its.length,bad:its.filter(i=>['over','lock','exp'].includes(status(i).k)).length,soon:its.filter(i=>status(i).k==='soon').length}}
function ordRow(p,d,tree){
  const ks=kids(p.id).filter(x=>placeShown(x.id)),st=ordStats(p.id),open=ordTree.has(p.id);
  return `<div class="orow" style="--d:${d};--c:${placeColor(p.id)}">${tree&&ks.length?`<button class="otog" data-otog="${esc(p.id)}" aria-expanded="${open}" aria-label="${open?'Zuklappen':'Aufklappen'}"></button>`:'<span class="otog sp"></span>'}<button class="onm" data-ocur="${esc(p.id)}"><span class="oic">${FOLDER_SVG}</span><span><b>${esc(p.name)}${st.bad?'<i class="odot" title="Überfällig oder gesperrt"></i>':st.soon?'<i class="odot soon" title="Bald fällig"></i>':''}</b><span class="meta">${ks.length?ks.length+' Unterordner · ':''}${st.n} Produkt${st.n===1?'':'e'}</span></span></button></div>`
   +(tree&&open&&ks.length?ks.map(k=>ordRow(k,d+1,true)).join(''):'')}
function ordCard(i){const s=status(i),l=last(i);
  return `<div class="pcard${sel.has(i.id)?' sel':''}">${ordSel?`<input type="checkbox" data-sel="${esc(i.id)}" ${sel.has(i.id)?'checked':''} aria-label="Auswählen">`:''}<button class="pcb" data-open="${esc(i.id)}"><span class="pct">${symHtml(itImg(i),'pthumb')}</span><span class="pcm"><b>${esc(i.name)}</b><span class="meta">${esc([i.maker,i.model].filter(Boolean).join(' · '))}</span><span class="meta mono">${esc(sn(i))}</span></span>${pill(s)}
  <span class="pc3"><span><em>Prüfung</em>${l?fmt(l.date):'–'}</span><span><em>Nächste Fälligkeit</em>${s.due?fmt(s.due):'–'}</span><span><em>Ablauf</em>${i.expiry?fmt(i.expiry):'–'}</span></span></button></div>`}
function ordItems(){let its=itemsAt(ordCur).filter(i=>!i.retired);
  if(ordSt)its=its.filter(i=>grp(status(i).k)===ordSt);
  const q=low(ordIQ.trim());if(q)its=its.filter(i=>low([i.name,i.maker,i.model,i.serial,i.tag,i.batch,i.category].join(' ')).includes(q));
  return its.sort(catSort)}
function ordListHtml(){
  if(!ordCur){const q=low(ordQ.trim());
    if(q){const hits=places.filter(p=>placeShown(p.id)&&low(p.name).includes(q)).slice(0,80);
      return hits.length?hits.map(p=>ordRow(p,0,false).replace('<span class="meta">',`<span class="meta">${esc(pathText(p.id))} · `)).join(''):'<div class="empty">Kein Ordner gefunden.</div>'}
    return kids(null).filter(p=>placeShown(p.id)).map(p=>ordRow(p,0,true)).join('')||'<div class="empty">Noch keine Ordner.</div>'}
  const its=ordItems();
  return `<div class="ocount"><span>${its.length} Produkt${its.length===1?'':'e'}</span><button class="linkbtn" data-act="ordsel">${ordSel?'Fertig':'Mehrfachauswahl'}</button></div>`+(its.length?catFold(foldSets(its),'o:'+ordCur,l=>l.slice().sort(catSort).map(ordCard).join(''),!!(ordIQ.trim()||ordSt)):'<div class="empty">Keine Produkte.</div>')}
function renderOrd(listOnly){
  const box=$('#ordview');if(!box)return;const sec=box.closest('section');
  sec.classList.toggle('ordmode',invMode!=='list');document.querySelectorAll('[data-invmode]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.invmode===invMode));
  if(invMode==='neu'){box.innerHTML=recentHtml();fillThumbs(box);return}
  if(invMode!=='ordner'){box.innerHTML='';return}
  if(ordCur&&!placeById(ordCur))ordCur=null;
  if(listOnly&&$('#ordlist')){$('#ordlist').innerHTML=ordListHtml();fillThumbs($('#ordlist'));return}
  if(!ordCur){box.innerHTML=`<input type="search" id="ordq" class="osearch" placeholder="Ordner suchen" value="${esc(ordQ)}" aria-label="Ordner suchen"><div id="ordlist" class="olist">${ordListHtml()}</div>`;return}
  const p=placeById(ordCur),ks=kids(ordCur).filter(x=>placeShown(x.id)),fk=fixedKind(ordCur);
  box.innerHTML=`<div class="ohead" style="--c:${placeColor(ordCur)}"><button class="oback" data-ocur="${esc(p.parent_id||'')}" aria-label="Zurück">‹</button><div><h3>${esc(p.name)}</h3>${p.parent_id?`<span class="meta">${esc(pathText(ordCur))}</span>`:''}</div><button class="btn sm" data-place="${esc(ordCur)}" title="Ordner-Details, Etikett, Inventur, Bearbeiten">⋯</button></div>
  ${ks.length?(ks.every(k=>fixedKind(k.id)==='person')?`<div class="pgrid">${ks.map(k=>{const n=itemsAt(k.id).length;return `<button class="pcell${n?' has':''}" data-ocur="${esc(k.id)}"><b>${esc(k.name)}</b><span>${n||'–'}</span></button>`}).join('')}</div>`:`<div class="olist">${ks.map(k=>ordRow(k,0,false)).join('')}</div>`):''}
  <div class="otools"><input type="search" id="ordiq" placeholder="Produkt suchen" value="${esc(ordIQ)}" aria-label="Produkte in diesem Ordner suchen"><select id="ordst" aria-label="Status"><option value="">Status: alle</option>${[['ok','Einsatzbereit'],['soon','Bald fällig'],['over','Überfällig / offen'],['lock','Gesperrt / abgelaufen']].map(([k,t])=>`<option value="${k}"${ordSt===k?' selected':''}>${t}</option>`).join('')}</select></div>
  <div id="ordlist">${ordListHtml()}</div>`;
  fillThumbs(box)}
// Zuletzt hinzugefügt: Produkte der letzten 14 Tage, nach Tag gruppiert, neueste zuerst
/* ---------- Inventar „Neu“: jede Aktivität der letzten 14 Tage (angelegt, zugewiesen, umgelagert, ausgegeben, verliehen, zurück, geprüft)
   Gleiche Produkte mit derselben Aktivität (gleicher Tag, gleiches Ziel, gleiche Person) stehen in einer aufklappbaren Zeile. */
let actMoves=null,actAt=0,actBusy=false;
async function loadActivity(force){
  if(actBusy||(!force&&actMoves&&Date.now()-actAt<30000))return;actBusy=true;
  const from=new Date(Date.now()-14*864e5).toISOString();
  const {data,error}=await allRows(()=>sb.from(T_MV).select('*').gte('at',from).order('at',{ascending:false}).order('id'));
  actBusy=false;actAt=Date.now();actMoves=error?[]:(data||[]);if(invMode==='neu')renderOrd();
}
function actKind(m){const f=m.from_text||'',t=m.to_text||'';
  if(f==='angelegt')return ['new','Neu angelegt',t];
  if(/^Verliehen an /.test(t))return ['loan','Verliehen',t.replace(/^Verliehen an /,'an ')];
  if(/^Verliehen/.test(f))return ['back','Zurück vom Verleih',t];
  if(/^Unterwegs nach /.test(t))return ['issue','Ausgegeben',t.replace(/^Unterwegs nach /,'nach ')];
  if(/ · Ausgabe \d+ angekommen/.test(t))return ['recv','Angekommen',t.replace(/ · Ausgabe \d+ angekommen.*/,'')];
  if(/ · Ausgabe \d+/.test(t))return ['issue','Ausgegeben',t];
  if(/^(Bestand|Einzelteil)/.test(f))return ['qty','Bestand geändert',t];
  if(/^Person: /.test(t))return ['person','An Person zugewiesen',t.replace(/^Person: /,'')];
  if(/^Person: /.test(f))return ['move','Von Person zurück',t||'ohne Ort'];
  return ['move','Umgelagert / zugewiesen',(f?f+' → ':'')+(t||'ohne Ort')]}
function actEvents(){
  const from=Date.now()-14*864e5,ev=[],byId=new Map(items.map(i=>[i.id,i]));
  const have=new Set();
  for(const m of actMoves||[]){const it=byId.get(m.item_id);if(!it)continue;const [k,l,d]=actKind(m);ev.push({at:new Date(m.at).getTime(),k,l,d,by:m.by_name||'',it});if(k==='new')have.add(it.id)}
  const who=id=>team.find(x=>x.user_id===id)?.name||'';
  for(const i of items){
    if(i.createdAt&&!have.has(i.id)){const t=new Date(i.createdAt).getTime();if(t>=from)ev.push({at:t,k:'new',l:'Neu angelegt',d:whereText(i)||'',by:who(i.createdBy),it:i})}
    for(const r of i.inspections||[]){if(!r.date)continue;const t=new Date(r.date+'T12:00:00').getTime();if(t>=from&&t<=Date.now()+864e5)ev.push({at:t,k:'insp',l:'Geprüft',d:r.result==='fail'?'nicht bestanden':r.result==='ok'||r.result==='pass'?'bestanden':(r.result||''),by:r.by||'',it:i,day:true})}}
  return ev.sort((a,b)=>b.at-a.at)}
const ACT_CLS={new:'p-new',loan:'p-soon',issue:'p-soon',recv:'p-ok',back:'p-ok',qty:'p-ret',person:'p-ok',move:'p-ok',insp:'p-ok'};
let actF='';
function recentHtml(){
  if(!actMoves){loadActivity();}
  const ev=actEvents().filter(e=>!actF||e.k===actF);
  const kinds=[['','Alle'],['new','Angelegt'],['move','Umgelagert'],['person','An Person'],['issue','Ausgabe'],['loan','Verleih'],['insp','Prüfung']];
  let out=`<p class="hint">Alle Aktivitäten der letzten 2 Wochen, neueste zuerst${actMoves?'':' · Verlauf wird geladen …'}</p><div class="chips" role="group" aria-label="Aktivität">${kinds.map(([k,t])=>`<button class="chip" data-actf="${k}" aria-pressed="${actF===k}">${t}</button>`).join('')}</div>`;
  if(!ev.length)return out+'<div class="empty">In den letzten 14 Tagen gab es hier keine Aktivität.</div>';
  const dayKey=t=>ds(new Date(t)),td=ds(new Date()),yd=ds(new Date(Date.now()-864e5));
  // zusammenfassen: gleicher Tag + gleiche Aktivität + gleiches Ziel + gleiche Person + gleiches Produkt
  const groups=[],m=new Map();
  for(const e of ev){const key=[dayKey(e.at),e.k,e.d,e.by,isBulk(e.it)?'b:'+e.it.id:gKey(e.it)].join('|');let g=m.get(key);if(!g){g={key,day:dayKey(e.at),list:[],seen:new Set()};m.set(key,g);groups.push(g)}if(!g.seen.has(e.it.id)){g.seen.add(e.it.id);g.list.push(e)}}
  let cur='';
  for(const g of groups){
    if(g.day!==cur){cur=g.day;const n=groups.filter(x=>x.day===cur).reduce((k,x)=>k+x.list.length,0);out+=`<h3 class="h3s rday">${cur===td?'Heute':cur===yd?'Gestern':new Date(g.list[0].at).toLocaleDateString('de-DE',{weekday:'long',day:'2-digit',month:'2-digit'})}<span class="meta"> · ${n}</span></h3>`}
    const e=g.list[0],i=e.it,tm=e.day?'':new Date(e.at).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'})+' Uhr',
      line=`<span class="pill ${ACT_CLS[e.k]||'p-ok'}">${esc(e.l)}</span> ${esc(e.d||'')}`,meta=[tm,e.by].filter(Boolean).map(esc).join(' · ');
    if(g.list.length<2){out+=`<div class="actrow"><div class="actl">${line}<span class="meta">${meta}</span></div>${ordCard(i)}</div>`;continue}
    const k='act|'+g.key;
    out+=`<details class="grp actgrp" data-gk="${esc(k)}"${openG.has(k)?' open':''}><summary class="row grow srow s-${grp(worst(g.list.map(x=>x.it)).k)}"><span class="nm nmimg">${symHtml(itImg(i),'ithumb')}<span>${esc(i.name)} <b class="gcnt">${pcs(g.list.length)}</b><span class="meta">${line}</span><span class="meta">${meta}${meta?' · ':''}antippen zum Öffnen</span></span></span><span class="gright">${pill(worst(g.list.map(x=>x.it)))}</span></summary><div class="gsub">${g.list.map(x=>ordCard(x.it)).join('')}</div></details>`}
  return out}
function ordGo(id){ordCur=id||null;ordIQ='';ordSt='';if(ordCur)chainOf(ordCur).forEach(x=>ordTree.add(x.id));renderOrd();window.scrollTo(0,0)}
function renderInventory(){
  $('#chips').innerHTML=FILTERS.map(([k,t])=>{const n=items.filter(i=>{const g=grp(status(i).k);return k==='alle'?g!=='ret':g===k}).length;return `<button class="chip" data-filter="${k}" aria-pressed="${filter===k}">${t} · ${n}</button>`}).join('');
  {const fp=$('#fplace'),fq=$('#fperson');
    const USE=['__stock','__any','__lent','__transit','__unsorted'];
    if(placeF&&placeF!=='__none'&&!placeById(placeF))placeF='';if(personF&&!USE.includes(personF)&&!personById(personF))personF='';
    // 1. Standort (alle oder ein Standort)
    const site=placeF&&placeF!=='__none'?siteOf(placeF):'';
    fp.innerHTML=`<option value="">Alle Standorte</option>${kids(null).filter(p=>placeShown(p.id)).map(p=>`<option value="${esc(p.id)}"${p.id===site?' selected':''}>${esc(p.name)}</option>`).join('')}<option value="__none"${placeF==='__none'?' selected':''}>– ohne Ort –</option>`;
    // 2. Ordner im gewählten Standort (aufklappbarer Ordnerbaum)
    {const w=$('#fsubw');if(w)w.innerHTML=site&&kids(site).length?placePick('fsub',placeF!==site?placeF:'',{empty:'Alle Ordner in '+(placeById(site)?.name||''),root:site,all:!hideOthers}):`<select disabled aria-label="Ordner"><option>${site?'Keine Unterordner':'Ordner (erst Standort)'}</option></select>`}
    // 4. Art der Verwendung
    const pp=personF&&!USE.includes(personF)?personById(personF):null;
    fq.innerHTML=`<option value="">Alle Verwendungen</option>${[['__stock','Lagerbestand'],['__any','Persönlich zugewiesen'],['__transit','Unterwegs'],['__lent','Verliehen'],['__unsorted','Noch einzuräumen']].map(([v,t])=>`<option value="${v}"${personF===v?' selected':''}>${t}</option>`).join('')}${pp?`<option value="${esc(pp.id)}" selected>Person: ${esc(pp.name)}</option>`:''}`;
    {const fc=$('#fcat');if(fc){const act=items.filter(i=>!i.retired),cnt=c=>act.filter(i=>low(i.category)===low(c)).reduce((n,i)=>n+(isBulk(i)?+i.qty||0:1),0),extra=[...new Set(act.map(i=>i.category).filter(c=>c&&!CATS.some(x=>low(x)===low(c))))];
      fc.innerHTML=`<option value="">Alle Kategorien</option>`+abc([...CATS,...extra]).map(c=>{const n=cnt(c);return `<option value="${esc(c)}"${low(c)===low(catF)?' selected':''}>${esc(c)} (${n})</option>`}).join('')}}
  }
  {const bf=$('#bf'),want=(lvl()>=3?'place,person,':'')+'batch,expiry,interval';
    if([...bf.options].map(o=>o.value).join(',')!==want){const T={place:'Ort',person:'Person',batch:'Charge',expiry:'Lebensdauer bis',interval:'Prüfintervall (Monate)'};bf.innerHTML=want.split(',').map(k=>`<option value="${k}">${T[k]}</option>`).join('');bulkField()}}
  if(!$('#bvwrap').innerHTML)bulkField();
  const v=visible();
  for(const id of [...sel])if(!items.some(i=>i.id===id))sel.delete(id);
  $('#bulk').hidden=!sel.size;$('#bulkn').textContent=sel.size+' ausgewählt';
  const all=v.length&&v.every(i=>sel.has(i.id));
  $('#tbl').innerHTML=v.length?`<thead><tr><th><input type="checkbox" id="selall" aria-label="Alle auswählen" ${all?'checked':''}></th><th>Ausrüstung</th><th>Kategorie</th><th>Ort / Person</th><th>Nächste Prüfung</th><th>Status</th></tr></thead><tbody>`+
    invRowsByCat(foldSets(v))+'</tbody>'
    :`<tbody><tr><td><div class="empty">Keine Treffer. ${query?'Suche anpassen oder ':''}<button class="btn sm need3" data-act="new">Ausrüstung anlegen</button></div></td></tr></tbody>`;
  $('#tbl').querySelectorAll('[data-ind]').forEach(x=>x.indeterminate=true);
  fillThumbs($('#tbl'));
  renderTree();
  renderOrd();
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
function findCodes(code){
  const p=parseCode(code);if(!p.raw)return [];
  const keys=[low(p.raw),low(p.serial)];
  for(const f of [i=>keys.includes(low(i.tag)),i=>i.serial&&keys.includes(low(i.serial)),i=>i.tag&&low(parseCode(i.tag).serial)===low(p.serial),i=>i.batch&&low(i.batch)===low(p.raw)]){const m=items.filter(f);if(m.length)return m}
  return [];
}
// Mengenartikel gibt es je Ort einmal: bevorzugt der zuletzt benutzte Ort, sonst Bestand an eigenen Standorten
let lastBulkPlace=ls.get('pb.bulkplace')||'';
function findCode(code,pref){
  const m=findCodes(code);if(m.length<2)return m[0]||null;
  const stock=i=>!i.transferId&&!i.retired;
  return (pref&&m.find(pref))||m.find(i=>stock(i)&&i.placeId&&i.placeId===lastBulkPlace)||m.find(i=>stock(i)&&placeAllowed(i.placeId))||m.find(stock)||m[0];
}
function codeFacts(p){
  const f=[['Seriennummer',p.serial],['Artikelnummer',p.ref],['Charge',p.batch],['Hergestellt',p.mfg?fmt(p.mfg)+' (laut '+p.mfgSrc+')':''],['Ablaufdatum',p.expiry?fmt(p.expiry):'']].filter(x=>x[1]);
  return f.length>1||p.serial!==p.raw?`<div class="facts" style="margin:0 0 18px">${f.map(([k,v])=>`<div><span>${k}</span><b>${esc(v)}</b></div>`).join('')}</div>`:'';
}
function doScan(code){
  code=String(code||'').trim();if(!code)return;
  if($('#ov').classList.contains('on')){if($('#setf'))return setScan(code);if($('#mset'))return msetScan(code)}
  if(location.hash==='#ausgabe'&&!$('#ov').classList.contains('on')&&xferOk){if(curOut()==='korb')return basketScan(code);if(curOut()==='verliehen'&&lvl()>=2)return retScan(code);if(curOut()==='unterwegs'&&toConfirm().length)return rcvScan(code)}
  if(scanMode==='move'){route('scannen');return moveScan(code)}
  if(scanMode==='inv'){route('scannen');return invScan(code)}
  {const pl=placeFromCode(code);if(pl){if(!placeById(pl))return toast('Diesen Ort gibt es nicht (mehr).');return showPlace(pl)}}
  const it=findCode(code), p=parseCode(code);
  recent=[{code,id:it?.id||null},...recent.filter(r=>r.code!==code)].slice(0,6);
  if(navigator.vibrate)navigator.vibrate(60);
  route('scannen');
  const r=$('#scanres');
  if(it){scanResult(it,p.raw);renderRecent();if(isBulk(it)&&lvl()>=2){const q=$('#qn');q&&q.focus()}r.scrollIntoView({block:'nearest'});return}
  else r.innerHTML=`<p class="sub" style="margin:0 0 6px">Neuer Code, noch keinem Produkt zugeordnet</p><h3 style="font-size:28px;overflow-wrap:anywhere">${esc(p.serial)}</h3>${p.serial!==p.raw?`<p class="sub" style="margin:4px 0 14px;overflow-wrap:anywhere">Gelesen: ${esc(p.raw)}</p>`:'<p></p>'}${codeFacts(p)}<button class="btn pri need3" data-newcode="${esc(code)}">Als neue Ausrüstung anlegen</button><p class="sub only-lt3" style="margin:8px 0 0">Neue Produkte legen Admins an.</p>`;
  renderRecent();fillThumbs(r);
  r.scrollIntoView({block:'nearest'});
}
function scanResult(it,raw){
  const r=$('#scanres'),s=status(it),bulk=isBulk(it);
  const others=bulk?items.filter(i=>i.id!==it.id&&isBulk(i)&&low(i.tag)===low(it.tag)):[];
  r.innerHTML=`<p class="sub" style="margin:0 0 6px;overflow-wrap:anywhere">Gefunden für <b>${esc(raw)}</b></p>${symHtml(itImg(it),'symscan')}<h3 style="font-size:28px">${esc(it.name)}</h3><p style="margin:8px 0 14px">${pill(s)}</p>
  <div class="idbox"><div><span>Marke</span><b>${esc(it.maker||'–')}</b></div><div><span>Type</span><b>${esc(it.model||it.name||'–')}</b></div>${it.serial||!bulk?`<div class="wide"><span>Seriennummer</span><b class="snbig">${esc(it.serial||'–')}</b></div>`:''}</div>
  <div class="facts" style="margin:0 0 18px">${bulk?`<div><span>Bestand</span><b class="qbig">${it.qty} Stück</b></div>`:''}<div><span>${it.personId?'Bei Person':'Ort'}</span><b>${esc(whereText(it).replace(/^Person: /,'')||'–')}</b></div><div><span>Letzte Prüfung</span><b>${last(it)?fmt(last(it).date):'–'}</b></div><div><span>Nächste Prüfung</span><b>${s.due?fmt(s.due):'–'}</b></div></div>
  ${bulk?qtyForm(it):''}
  ${others.length?`<p class="meta" style="margin:0 0 14px">Auch an anderen Orten: ${others.map(o=>`<button class="linkbtn" data-bulkpick="${esc(o.id)}">${esc(whereText(o)||'ohne Ort')}: ${o.qty} Stück${o.transferId?' ('+esc(lentText(o))+')':''}</button>`).join(' · ')}</p>`:''}
  ${itemXferBox(it)}${putBox(it)}<div class="acts">${canEditItem(it)?`<button class="btn pri need2" data-insp="${esc(it.id)}">Prüfung durchführen</button>`:''}<button class="btn" data-open="${esc(it.id)}">Details</button></div>${canEditItem(it)?'':`<p class="meta">Nur ansehen: gehört zu ${esc(whereText(it)||'einem anderen Standort')}.</p>`}`;
  r.dataset.raw=raw;fillThumbs(r);
}
/* Mengenartikel: Zubuchen / Entnehmen / Bestand setzen */
function qtyForm(it){
  if(!isBulk(it))return '';
  if(it.transferId)return '';
  if(!placeAllowed(it.placeId)&&it.placeId)return '';
  return `<form class="qtyf need2" id="qtyf" data-id="${esc(it.id)}"><label for="qn">Menge</label><div class="scanrow"><input id="qn" type="number" inputmode="numeric" min="1" step="1" placeholder="z. B. 50" autocomplete="off"><button class="btn y">+ Zubuchen</button><button type="button" class="btn" data-take="${esc(it.id)}">− Entnehmen …</button></div>
  <div class="qrow"><input id="qnote" placeholder="Notiz (optional), z. B. Lieferung, Übung" autocomplete="off" aria-label="Notiz"><button type="button" class="btn sm" data-qty="set">Bestand auf diese Zahl setzen</button></div>${canSplit(it)?`<div class="qrow"><button type="button" class="btn sm" data-split="${esc(it.id)}">In Einzelprodukte aufteilen (${it.qty} einzelne Produkte)</button></div>`:''}</form>`;
}
async function qtyChange(mode){
  const f=$('#qtyf');if(!f)return;const id=f.dataset.id,it=items.find(i=>i.id===id);if(!it)return;
  const n=parseInt($('#qn').value,10),note=($('#qnote')?.value||'').trim();
  if(!(n>=0)||(mode!=='set'&&!(n>0))){$('#qn').focus();return toast('Bitte eine Anzahl eingeben.')}
  if(mode==='sub'&&n>it.qty)return toast('Nur '+it.qty+' Stück da.');
  f.querySelectorAll('button').forEach(b=>b.disabled=true);
  const {data,error}=await sb.rpc('pb_qty',{item:id,delta:mode==='sub'?-n:n,absolute:mode==='set',note});
  f.querySelectorAll('button').forEach(b=>b.disabled=false);
  if(error)return toast(xErr(error));
  const old=it.qty;it.qty=data;if(it.placeId){lastBulkPlace=it.placeId;ls.set('pb.bulkplace',lastBulkPlace)}
  toast(mode==='set'?'Bestand gesetzt: '+data+' Stück':(mode==='sub'?'−':'+')+n+' '+(mode==='sub'?'entnommen':'zugebucht')+', Bestand jetzt '+data+' Stück'+(mode==='set'||data-old===(mode==='sub'?-n:n)?'':' (inzwischen auch von anderen geändert)'));
  render();
  if($('#ov').classList.contains('on')&&openId===id)showItem(id);
  else if($('#scanres')&&!$('#scanres').hidden&&location.hash==='#scannen'){scanResult(it,$('#scanres').dataset.raw||it.tag);const q=$('#qn');if(q)q.focus()}
}
/* Einzelprodukte aus Mengen: freie Etikett-Codes BASIS-01, -02 … (gegen alle vorhandenen Codes geprüft) */
function freeTags(base,n,taken){
  const have=new Set(items.map(i=>low(i.tag)));(taken||[]).forEach(t=>have.add(low(t)));
  base=String(base||'TEIL').trim()||'TEIL';const w=Math.max(2,String(n).length),out=[];let k=1;
  while(out.length<n&&k<100000){const t=base+'-'+String(k).padStart(w,'0');if(!have.has(low(t))){out.push(t);have.add(low(t))}k++}
  return out;
}
// viele neue Produkte mit einer Anfrage speichern (gleiche Spaltenregeln wie saveItem)
async function insertItems(list){
  if(!list.length)return true;
  list.forEach(it=>{if(!it.createdAt){it.createdAt=new Date().toISOString();it.createdBy=user?.id||null}});items.push(...list);render();
  const mk=()=>list.map(it=>{const r=stripCS(toRow(it));if(!lifeOk)LIFE_COLS.forEach(c=>delete r[c]);if(!lfOk)delete r.life_from;if(!imgOk)delete r.image_url;if(!qtyOk)delete r.qty;return r});
  let {error}=await sb.from(T_ITEMS).insert(mk());
  if(error&&imgOk&&(error.message||'').includes('image_url')){imgOk=false;({error}=await sb.from(T_ITEMS).insert(mk()))}
  if(error&&lfOk&&(error.message||'').includes('life_from')){lfOk=false;({error}=await sb.from(T_ITEMS).insert(mk()))}
  if(error&&lifeOk&&LIFE_COLS.some(c=>(error.message||'').includes(c))){lifeOk=false;({error}=await sb.from(T_ITEMS).insert(mk()))}
  if(error){toast(xErr(error));await loadAll();return false}
  return true;
}
const canSplit=it=>isBulk(it)&&!it.transferId&&lvl()>=3&&(!it.placeId||placeAllowed(it.placeId));
// n Stück eines Mengenartikels werden n einzelne Produkte am selben Ort. Gibt die Einzelprodukte zurück.
async function splitBulk(it,n,note){
  n=Math.min(n,it.qty);if(!(n>0))return null;
  const tags=freeTags(it.tag||it.model||it.name,n);
  if(tags.length<n){toast('Keine freien Etikett-Codes gefunden.');return null}
  const mk=t=>({...it,id:uuid(),qty:null,tag:t,transferId:null,inspections:[]});
  if(n>=it.qty){ // alles: der Eintrag selbst wird Produkt Nr. 1 (Verlauf, Fotos und Prüfungen bleiben dran)
    const {error}=await sb.from(T_ITEMS).update({qty:null,tag:tags[0]}).eq('id',it.id);
    if(error){toast(xErr(error));return null}
    Object.assign(it,{qty:null,tag:tags[0]});
    const rest=tags.slice(1).map(mk);if(!(await insertItems(rest)))return null;
    return [it,...rest];
  }
  const r=await sb.rpc('pb_qty',{item:it.id,delta:-n,absolute:false,note:note||(n+' Stück als Einzelprodukte angelegt')});
  if(r.error){toast(xErr(r.error));return null}
  it.qty=r.data;
  const list=tags.map(mk);if(!(await insertItems(list)))return null;
  return list;
}
function splitView(id){
  const it=items.find(i=>i.id===id);if(!it||!canSplit(it))return;
  openPanel(`<div class="ph"><h3>In Einzelprodukte aufteilen</h3><button class="btn sm" data-open="${esc(it.id)}">Abbrechen</button></div><div class="pb">
  <p class="sub">„${esc(it.name)}“ · ${it.qty} Stück · ${esc(whereText(it)||'ohne Ort')}</p>
  <p>Jedes Stück wird ein eigenes Produkt mit eigenem Etikett-Code (z. B. ${esc(freeTags(it.tag||it.model||it.name,2).join(', '))} …). Danach lässt sich jedes Produkt einzeln verschieben, ausgeben und prüfen.</p>
  <label class="l">Wie viele Stück aufteilen?<input id="sp-n" type="number" min="1" max="${it.qty}" step="1" inputmode="numeric" value="${it.qty}"></label>
  <label class="l">Seriennummern (optional, eine pro Zeile, in derselben Reihenfolge)<textarea id="sp-sns" rows="4" placeholder="z. B.&#10;24A1001&#10;24A1002"></textarea></label>
  <p class="hint">Hersteller, Modell, Charge und Daten werden übernommen. Seriennummern und Etiketten kannst du auch später bei jedem Produkt ändern.</p>
  <div class="acts" style="margin-top:16px"><button class="btn pri" data-act="splitgo" data-id="${esc(it.id)}">Aufteilen</button></div></div>`);
  $('#sp-n').select();
}
async function splitGo(id,btn){
  const it=items.find(i=>i.id===id);if(!it||!canSplit(it))return;
  const n=parseInt($('#sp-n').value,10);if(!(n>0&&n<=it.qty)){$('#sp-n').focus();return toast('Bitte 1 bis '+it.qty+' eingeben.')}
  const sns=($('#sp-sns')?.value||'').split(/\n/).map(x=>x.trim()).filter(Boolean);if(sns.length>n)return toast(sns.length+' Seriennummern, aber nur '+n+' Stück.');
  btn.disabled=true;const list=await splitBulk(it,n);if(!list){btn.disabled=false;return}
  for(let k=0;k<sns.length&&k<list.length;k++){const {error}=await sb.from(T_ITEMS).update({serial:sns[k]}).eq('id',list[k].id);if(error){toast(dbErr(error));break}}
  btn.disabled=false;
  toast(n+' Einzelprodukte angelegt'+(it.qty>0&&isBulk(it)?', '+it.qty+' Stück bleiben als Menge':''));
  await loadAll();if(placeById(list[0].placeId))showPlace(list[0].placeId);else showItem(list[0].id);
}

/* Entnehmen: wohin gehen die Stück? */
let takeFromScan=false;
// nach dem Entnehmen: zurück zur Scan-Seite, wenn man von dort kam
function takeBack(it,fn){if(takeFromScan){takeFromScan=false;closePanel();render();if($('#scanres')&&!$('#scanres').hidden){const x=items.find(i=>i.id===it.id);if(x)scanResult(x,$('#scanres').dataset.raw||x.tag);else $('#scanres').hidden=true}return}fn()}
function takeView(id){
  const it=items.find(i=>i.id===id);if(!it||!isBulk(it))return;
  takeFromScan=!$('#ov').classList.contains('on')&&location.hash==='#scannen';
  const n0=parseInt($('#qn')?.value,10),n=n0>0&&n0<=it.qty?n0:1,note=($('#qnote')?.value||'').trim(),adm=lvl()>=3;
  const ps=[...people].sort((a,b)=>a.name.localeCompare(b.name,'de'));
  openPanel(`<div class="ph"><h3>Entnehmen</h3><button class="btn sm" ${takeFromScan?'data-act="close"':`data-open="${esc(it.id)}"`}>Abbrechen</button></div>
  <form class="pb" id="takef" data-id="${esc(it.id)}" data-mode="${adm?'place':'gone'}"><p class="sub" style="margin-top:0">„${esc(it.name)}“ · Bestand ${it.qty} Stück · ${esc(whereText(it)||'ohne Ort')}</p>
  <label class="l">Wie viele Stück?<input id="tk-n" type="number" min="1" max="${it.qty}" step="1" inputmode="numeric" value="${n}"></label>
  <fieldset class="loc w" style="margin-top:14px"><legend>Wohin kommen sie?</legend>
  <div class="seg" role="group" aria-label="Wohin">${adm?`<button type="button" data-tkmode="place" aria-pressed="true">Anderer Ort / Standort</button>`:''}<button type="button" data-tkmode="gone" aria-pressed="${!adm}">Verbraucht / weg</button></div>
  <div class="tk-b" data-for="place" ${adm?'':'hidden'}>${ppHtml('t','',{all:true})}<small class="hint" id="tk-phint">Jeder Ordner und jeder Standort ist wählbar.</small>
   <label class="chk1"><input type="checkbox" id="tk-single" checked> Als Einzelprodukte führen (jedes Stück einzeln verschiebbar und im Bestand sichtbar)</label></div>
  <div class="tk-b" data-for="person" hidden><label class="l">Person<select id="tk-psel"><option value="">– bitte wählen –</option>${ps.map(p=>`<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}<option value="__new">+ Neue Person …</option></select></label>
   <label class="l" id="tk-pneww" hidden>Name der neuen Person<input id="tk-pnew" autocomplete="off"></label>
   <small class="hint">Jedes Stück wird ein eigenes Produkt, das dieser Person zugewiesen ist.</small></div>
  <div class="tk-b" data-for="gone" ${adm?'hidden':''}><small class="hint">Die Stückzahl wird nur abgezogen (z. B. verbraucht oder entsorgt).${adm?'':' An andere Orte oder Personen geben nur Admins aus.'}</small></div>
  </fieldset>
  <label class="l">Notiz (optional)<input id="tk-note" value="${esc(note)}" placeholder="z. B. für Übung, Nachschub Wien" autocomplete="off"></label>
  <p id="tk-err" style="color:var(--bad)" hidden></p>
  <div class="acts" style="margin-top:16px"><button class="btn pri" id="tk-go">Entnehmen</button></div></form>`);
  takeHint();$('#tk-n').select();
}
function takeMode(m){const f=$('#takef');if(!f)return;f.dataset.mode=m;
  f.querySelectorAll('[data-tkmode]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.tkmode===m));
  f.querySelectorAll('.tk-b').forEach(b=>b.hidden=b.dataset.for!==m);takeHint()}
function takeHint(){
  const f=$('#takef');if(!f)return;const it=items.find(i=>i.id===f.dataset.id),h=$('#tk-phint'),t=ppValue('t'),g=$('#tk-go');
  const n=parseInt($('#tk-n')?.value,10)||0,nT=n===1?'1 Stück':n+' Stück',m=f.dataset.mode;
  if(h&&it){const far=t&&!sameSite(it.placeId,t);
    h.textContent=!t?'Jeder Ordner und jeder Standort ist wählbar.':far?'Anderer Standort: Die Produkte werden dorthin ausgegeben (mit Ausgabeschein)'+(kids(t).length?' und dort als „noch einzuräumen“ angezeigt, bis jemand sie in den genauen Ordner legt.':'.'):'Die Produkte werden sofort nach „'+pathText(t)+'“ umgelagert.'}
  if(g)g.textContent=m==='gone'?nT+' abziehen':m==='person'?nT+' an Person geben':nT+(t?' nach '+(placeById(t)?.name||''):'')+' bringen';
}
const siteOf=id=>chainOf(id)[0]?.id||null;
const sameSite=(a,b)=>!!a&&!!b&&siteOf(a)===siteOf(b)&&placeAllowed(b);
async function takeGo(f){
  const it=items.find(i=>i.id===f.dataset.id);if(!it||!isBulk(it))return;
  const err=t=>{const p=$('#tk-err');p.hidden=false;p.textContent=t;return false};
  const n=parseInt($('#tk-n').value,10),note=$('#tk-note').value.trim(),m=f.dataset.mode;
  if(!(n>0))return err('Bitte eine Anzahl eingeben.');
  if(n>it.qty)return err('Nur '+it.qty+' Stück da.');
  const btn=$('#tk-go');btn.disabled=true;const done=()=>{btn.disabled=false};
  if(m==='gone'){
    const {data,error}=await sb.rpc('pb_qty',{item:it.id,delta:-n,absolute:false,note:note||'entnommen'});done();
    if(error)return err(xErr(error));it.qty=data;toast('−'+n+' entnommen, Bestand jetzt '+data+' Stück');render();return takeBack(it,()=>showItem(it.id));
  }
  if(m==='person'){
    let pid=$('#tk-psel').value;
    if(pid==='__new'){const p=await ensurePerson($('#tk-pnew').value);if(!p){done();return err('Bitte den Namen der neuen Person eingeben.')}pid=p.id}
    if(!pid){done();return err('Bitte die Person wählen.')}
    const pn=personName(pid),list=await splitBulk(it,n,(note?note+' · ':'')+'an '+pn);if(!list)return done();
    const {error}=await sb.from(T_ITEMS).update({person_id:pid,place_id:null}).in('id',list.map(i=>i.id));done();
    if(error){await loadAll();return err(xErr(error))}
    toast((n===1?'1 Produkt':n+' Produkte')+' an '+pn+' gegeben');await loadAll();return takeBack(it,()=>showItem(list[0].id));
  }
  const t=ppValue('t');if(!t){done();return err('Bitte den Ort oder Standort wählen.')}
  if(t===it.placeId){done();return err('Das ist der Ort, an dem die Produkte schon sind.')}
  const single=$('#tk-single').checked,near=sameSite(it.placeId,t);
  let ids=[it.id],qtys=[n];
  if(single){const list=await splitBulk(it,n,(note?note+' · ':'')+'nach '+pathText(t));if(!list)return done();ids=list.map(i=>i.id);qtys=null}
  if(near){
    const {error}=single?await sb.from(T_ITEMS).update({place_id:t}).in('id',ids):await sb.rpc('pb_bulk_move',{item:it.id,n,at:t});done();
    if(error){await loadAll();return err(xErr(error))}
    toast(n+' Stück nach '+pathText(t)+' umgelagert'+(single?' (als Einzelprodukte)':''));await loadAll();return takeBack(it,()=>showPlace(t));
  }
  const args={ids,target:t,note};if(staffOk)args.confirm=!!it.placeId&&siteOf(it.placeId)!==siteOf(t);if(qtys)args.qtys=qtys;
  const {data,error}=await sb.rpc('pb_issue',args);done();
  if(error){await loadAll();return err(xErr(error))}
  toast(n+' Stück an '+pathText(t)+' ausgegeben (Ausgabe '+data+')'+(kids(t).length?'. Dort sind sie als „noch einzuräumen“ markiert.':'.'));await loadAll();
  return takeBack(it,()=>items.some(i=>i.id===it.id&&i.qty>0)?showItem(it.id):closePanel());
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
let camMulti=false,camLast='',camLastT=0;
async function startCamera(cb,multi){
  camCb=cb||doScan;camMulti=!!multi;camLast='';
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
  ctl+='<div id="camtxt" class="ocrres"></div>';$('#camctl').innerHTML=ctl;
  $('#camhint').textContent=(camMulti?'Mehrere Codes nacheinander scannen. ':'')+'Barcode, QR-Code oder Seriennummer in den gelben Rahmen halten, etwa 10 bis 15 cm Abstand. Bei glänzendem Metall leicht schräg halten, damit nichts spiegelt.';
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
      if(code&&id===camLoop){
        if(!camMulti){const cb=camCb;closeCam();cb(code);return}
        if(code!==camLast||Date.now()-camLastT>2500){camLast=code;camLastT=Date.now();camCb(code);$('#camhint').textContent='Erfasst: '+parseCode(code).serial+' · nächsten Code scannen oder schließen'}
        setTimeout(tick,700);return}
    }
    setTimeout(tick,60);
  };
  tick();
  setTimeout(()=>camText(id),1200); // kein Barcode gefunden? Dann zusätzlich Text lesen
}
// Text (Seriennummer) im Kamerabild lesen, parallel zur Barcode-Suche.
// Wird dieselbe Nummer zweimal hintereinander erkannt, gilt sie als gescannt; sonst Vorschläge zum Antippen.
let camTxtPrev='',camTxtT=0;
function camHit(code){
  if(!code||!camStream)return;
  if(!camMulti){const cb=camCb;closeCam();cb(code);return}
  if(code!==camLast||Date.now()-camLastT>2500){camLast=code;camLastT=Date.now();camCb(code);$('#camhint').textContent='Erfasst: '+code+' · nächsten Code scannen oder schließen'}
}
async function camText(id){
  if(id!==camLoop||!camStream)return;
  const v=$('#vid');let w;
  try{w=await ocrInit()}catch(e){return}
  if(id!==camLoop||!camStream)return;
  if(v.readyState>=2&&v.videoWidth){
    let c=[];
    try{c=ocrCands(await w.recognize(ocrFrame(v,false,[0.04,0.2,0.92,0.6])))}catch(e){}
    if(id!==camLoop||!camStream)return;
    const box=$('#camtxt'),best=c[0]?.t||'';
    if(box)box.innerHTML=c.length?`<p class="meta">Text erkannt – antippen zum Übernehmen:</p><div class="ocrc">${c.slice(0,5).map(x=>`<button type="button" class="btn sm" data-camtxt="${esc(x.t)}">${esc(x.t)}</button>`).join('')}</div>`:'';
    if(best&&best.length>=4&&best===camTxtPrev&&Date.now()-camTxtT<6000){camTxtPrev='';camHit(best);if(!camStream||id!==camLoop)return;if(box)box.innerHTML=''}
    else{camTxtPrev=best;camTxtT=Date.now()}
  }
  setTimeout(()=>camText(id),camMulti?900:500);
}
/* ---------- Texterkennung: Seriennummer mit der Kamera lesen (Tesseract, läuft im Handy) ---------- */
let ocrWorker=null,ocrBusy=false,ocrCb=null,ocrMulti=false;
function loadScript(src){return new Promise((res,rej)=>{if([...document.scripts].some(x=>x.src.endsWith(src)))return res();const t=document.createElement('script');t.src=src;t.onload=res;t.onerror=()=>rej(new Error('Laden fehlgeschlagen'));document.head.appendChild(t)})}
async function ocrInit(){
  if(ocrWorker)return ocrWorker;
  await loadScript('vendor/ocr/tesseract.min.js');
  const base=new URL('vendor/ocr/',location.href).href;
  ocrWorker=await Tesseract.createWorker('eng',1,{workerPath:base+'worker.min.js',corePath:base,langPath:base+'lang',gzip:true,workerBlobURL:false});
  await ocrWorker.setParameters({tessedit_char_whitelist:'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-./',tessedit_pageseg_mode:'11',preserve_interword_spaces:'0'});
  return ocrWorker;
}
// Ausschnitt im Rahmen holen, vergrößern, in Graustufen mit kräftigem Kontrast
function ocrFrame(v,invert,r=[0.05,0.32,0.90,0.36]){
  const W=v.videoWidth,H=v.videoHeight,cw=v.clientWidth||W,ch=v.clientHeight||H,k0=Math.max(cw/W,ch/H),ox=(W*k0-cw)/2,oy=(H*k0-ch)/2;
  const sx=Math.max(0,Math.round((cw*r[0]+ox)/k0)),sy=Math.max(0,Math.round((ch*r[1]+oy)/k0)),sw=Math.min(W-sx,Math.round(cw*r[2]/k0)),sh=Math.min(H-sy,Math.round(ch*r[3]/k0));
  const k=Math.min(3,Math.max(1,1800/sw)),c=document.createElement('canvas');c.width=Math.round(sw*k);c.height=Math.round(sh*k);
  const x=c.getContext('2d',{willReadFrequently:true});x.drawImage(v,sx,sy,sw,sh,0,0,c.width,c.height);
  const d=x.getImageData(0,0,c.width,c.height),a=d.data;let lo=255,hi=0;const g=new Uint8Array(a.length/4);
  for(let i=0,j=0;i<a.length;i+=4,j++){const y=(a[i]*0.3+a[i+1]*0.59+a[i+2]*0.11)|0;g[j]=y;if(y<lo)lo=y;if(y>hi)hi=y}
  const span=Math.max(1,hi-lo);
  for(let i=0,j=0;i<a.length;i+=4,j++){let y=(g[j]-lo)*255/span;if(invert)y=255-y;a[i]=a[i+1]=a[i+2]=y}
  x.putImageData(d,0,0);return c;
}
// Kandidaten: Wörter mit mindestens einer Ziffer, längere zuerst; dazu ganze Zeilen
function ocrCands(res){
  const out=[],add=(t,c)=>{t=String(t||'').replace(/^[-./]+|[-./]+$/g,'').trim();if(t.length>=3&&/\d/.test(t)&&!out.some(o=>o.t===t))out.push({t,c:c||0})};
  const words=res?.data?.words||(res?.data?.blocks||[]).flatMap(b=>(b.paragraphs||[]).flatMap(p=>(p.lines||[]).flatMap(l=>l.words||[])));
  (words||[]).forEach(w=>add(w.text,w.confidence));
  const txt=String(res?.data?.text||''),pre=/^(S\/?N|SER(IAL)?(NO)?|NO|LOT|NR)[.:]?/i;
  txt.split(/\n/).forEach(l=>{const t=l.replace(/\s+/g,'');if(t.length<=24){const u=t.replace(pre,'');if(u!==t)add(u,70);add(t,50)}});
  txt.split(/\s+/).forEach(t=>add(t,40));
  return out.sort((a,b)=>(b.c>=60)-(a.c>=60)||b.t.length-a.t.length).slice(0,8);
}
async function startOcr(cb,multi){
  ocrCb=cb;ocrMulti=!!multi;
  if(!navigator.mediaDevices?.getUserMedia)return toast('Kamera wird von diesem Browser nicht unterstützt.');
  $('#camov').classList.add('on','ocr');$('#camov h3').textContent='Seriennummer lesen';$('#camctl').innerHTML='';$('#camhint').textContent='Kamera wird gestartet …';
  ocrInit().catch(()=>{});
  try{camStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}},audio:false})}
  catch(e){closeCam();return toast('Kein Kamerazugriff. Bitte im Browser erlauben.')}
  if(!$('#camov').classList.contains('on')){stopCamera();return}
  const v=$('#vid');v.srcObject=camStream;await v.play().catch(()=>{});
  const track=camStream.getVideoTracks()[0],caps=track.getCapabilities?track.getCapabilities():{};torchOn=false;
  $('#camctl').innerHTML=`<button type="button" class="btn pri" data-act="ocrshot">Text lesen</button>${caps.torch?'<button type="button" class="btn sm" data-act="torch" aria-pressed="false">Licht an</button>':''}${caps.zoom&&caps.zoom.max>caps.zoom.min?`<label class="zoom">Zoom<input type="range" id="zoom" min="${caps.zoom.min}" max="${caps.zoom.max}" step="${caps.zoom.step||0.1}" value="${track.getSettings().zoom||caps.zoom.min}"></label>`:''}<div id="ocrres" class="ocrres"></div>`;
  $('#camhint').textContent='Seriennummer waagrecht in den gelben Streifen, ruhig halten, dann „Text lesen“. Bei Metall leicht schräg halten, damit nichts spiegelt.';
}
async function ocrShot(btn){
  if(ocrBusy)return;const v=$('#vid');if(!v||!v.videoWidth)return;
  ocrBusy=true;btn.disabled=true;const box=$('#ocrres');box.innerHTML='<p class="meta">Wird gelesen …'+(ocrWorker?'':' (beim ersten Mal wird die Texterkennung geladen, ca. 7 MB)')+'</p>';
  try{
    const w=await ocrInit();let c=ocrCands(await w.recognize(ocrFrame(v,false)));
    if(!c.length)c=ocrCands(await w.recognize(ocrFrame(v,true))); // helle Schrift auf dunklem Grund
    box.innerHTML=c.length?`<p class="meta">Erkannt – richtige Nummer antippen oder unten korrigieren:</p><div class="ocrc">${c.map(x=>`<button type="button" class="btn sm" data-ocrpick="${esc(x.t)}">${esc(x.t)}</button>`).join('')}</div><span class="inrow"><input id="ocrtxt" value="${esc(c[0].t)}" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="Erkannter Text"><button type="button" class="btn sm y" data-act="ocrok">Übernehmen</button></span>`
      :'<p class="meta">Keine Nummer erkannt. Näher heran, mehr Licht oder Handy etwas schräg halten und nochmal „Text lesen“.</p>';
  }catch(e){box.innerHTML='<p class="meta">Texterkennung konnte nicht geladen werden. Bitte Internetverbindung prüfen.</p>'}
  ocrBusy=false;btn.disabled=false;
}
function ocrTake(t){t=String(t||'').trim();if(!t)return;const cb=ocrCb;
  if(ocrMulti){$('#ocrres').innerHTML='<p class="meta">✓ '+esc(t)+' übernommen · nächste Nummer lesen oder schließen</p>';cb&&cb(t)}
  else{closeCam();cb&&cb(t)}}
function stopCamera(){camLoop++;if(camStream){camStream.getTracks().forEach(t=>t.stop());camStream=null}}
function closeCam(){stopCamera();$('#camov').classList.remove('on','ocr');{const h=$('#camov h3');if(h)h.textContent='Kamera-Scan'}const v=$('#vid');if(v)v.srcObject=null}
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
  const {data,error}=await allRows(()=>sb.from(T_PH).select('*').order('created_at',{ascending:false}).order('id'));
  if(error){photosOk=false;photos=[];return}
  photosOk=true;photos=data;
}
const photoAt={};
async function fillThumbs(root){
  root=root||document;
  const imgs=[...root.querySelectorAll('img[data-path]')];if(!imgs.length)return;
  const now=Date.now(),need=[...new Set(imgs.map(i=>i.dataset.path).filter(p=>!photoUrls[p]||(photoAt[p]&&now-photoAt[p]>50*6e4)))];
  if(need.length){
    const {data,error}=await sb.storage.from(BUCKET).createSignedUrls(need,3600);
    if(!error&&data)data.forEach(d=>{if(d.signedUrl){photoUrls[d.path]=d.signedUrl;photoAt[d.path]=now}});
  }
  imgs.forEach(i=>{const u=photoUrls[i.dataset.path];if(u&&i.src!==u)i.src=u});
}
async function shrink(file,max=1600,q=0.82){
  let src;
  try{src=await createImageBitmap(file,{imageOrientation:'from-image'})}
  catch(e){src=await new Promise((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=()=>rej(new Error('Bildformat wird nicht unterstützt'));i.src=URL.createObjectURL(file)})}
  const w=src.width,h=src.height,k=Math.min(1,max/Math.max(w,h));
  const c=document.createElement('canvas');c.width=Math.round(w*k);c.height=Math.round(h*k);
  c.getContext('2d').drawImage(src,0,0,c.width,c.height);
  return await new Promise((res,rej)=>c.toBlob(b=>b?res(b):rej(new Error('Bild konnte nicht umgewandelt werden')),'image/jpeg',q));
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
  return `<h3 style="font-size:20px;margin:0 0 10px">Fotos${ph.length?' · '+ph.length:''}</h3><div class="pgrid">${ph.map(thumb).join('')}<label class="padd need2"><span>+ Foto</span><input type="file" accept="image/*" multiple data-upitem="${esc(it.id)}"></label></div>`;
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
  <form id="phform" class="need2" data-id="${esc(p.id)}" style="margin-top:14px"><label class="l">Bemerkung<span class="inrow"><input id="ph-cap" value="${esc(p.caption)}" placeholder="z. B. Abrieb am Seilende"><button class="btn sm pri">Speichern</button></span></label></form>
  <div class="acts need3" style="margin-top:16px"><button class="btn danger" data-phdel="${esc(p.id)}">Foto löschen</button></div></div>`;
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

/* ---------- Symbolbild: aus dem Internet suchen oder einfügen ---------- */
// gespeichert wird entweder eine Bildadresse (https://…) oder "sb:PFAD" für ein hochgeladenes Bild im Speicher
let imgOk=true;
const symHtml=(v,cls)=>!v?'':v.startsWith('sb:')?`<img class="${cls}" data-path="${esc(v.slice(3))}" alt="" loading="lazy">`:safeUrl(v)?`<img class="${cls}" src="${esc(v)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.classList.add('broken')">`:'';
// Bild eines Produkts: eigenes Symbolbild, sonst das Bild aus dem Produktkatalog (per Verknüpfung oder gleichem Namen/Hersteller)
function itImg(i){if(!i)return '';if(i.image)return i.image;let c=i.catalogId&&catById(i.catalogId);
  if(!c){const n=low((i.name||'').trim()),m=low((i.maker||'').trim());c=catalog.find(x=>x.image_url&&low((x.name||'').trim())===n&&(!m||!x.maker||low(x.maker.trim())===m))}
  return c?.image_url||''}
const isImgUrl=u=>/\.(jpe?g|png|webp|gif|avif)(\?|#|$)/i.test(u)||/^https?:\/\/[^/]*(upload\.wikimedia\.org|images\.|img\.|cdn\.)/i.test(u);
function symQuery(){const g=k=>($('#f-'+k)?.value||'').trim();return [g('maker'),g('model'),g('name')].filter(Boolean).join(' ')}
function symSet(v){const h=$('#f-image');if(!h)return;h.value=v||'';const p=$('#symprev');p.innerHTML=v?symHtml(v,'symimg'):'<span class="meta">Kein Bild</span>';fillThumbs(p);$('[data-act=symclear]').hidden=!v}
function symCand(list){return list.length?`<div class="symgrid">${list.map(u=>`<button type="button" class="symc" data-sympick="${esc(u)}" aria-label="Dieses Bild nehmen">${symHtml(u,'symimg')}</button>`).join('')}</div>`:''}
async function symFromPage(url){ // Produktbild einer Webseite (og:image) über microlink.io
  try{const r=await fetch('https://api.microlink.io/?url='+encodeURIComponent(url));const j=await r.json();
    const u=j?.data?.image?.url;return u&&safeUrl(u)?[u]:[]}catch(e){return []}
}
async function symWikimedia(q){
  try{const r=await fetch('https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrnamespace=6&gsrlimit=12&prop=imageinfo&iiprop=url|mime&iiurlwidth=400&gsrsearch='+encodeURIComponent(q));
    const j=await r.json();return Object.values(j?.query?.pages||{}).sort((a,b)=>(a.index||0)-(b.index||0)).map(p=>p.imageinfo?.[0]).filter(x=>x&&/^image\/(jpeg|png|webp)/.test(x.mime)&&x.thumburl).map(x=>x.thumburl)}catch(e){return []}
}
async function symSearch(){
  const box=$('#sympick');if(!box)return;box.hidden=false;
  const q=symQuery(),man=safeUrl(($('#f-manual')?.value||'').trim().replace(/^(?!https?:\/\/)(?=\S)/,'https://'));
  box.innerHTML=`<p class="sub" style="margin:0 0 8px">${q?'Suche nach: <b>'+esc(q)+'</b>':'Tipp: erst Bezeichnung, Hersteller oder Modell eintragen.'}</p>
  ${man?'<h4>Von der Herstellerseite</h4><div id="symman"><p class="meta">Wird geladen …</p></div>':''}
  ${q?'<h4>Freie Bilder (Wikimedia)</h4><div id="symwm"><p class="meta">Wird gesucht …</p></div>':''}
  <h4>Selbst im Internet suchen</h4>
  <p class="meta" style="margin:0 0 8px">Bild in der Suche lange antippen bzw. rechts klicken → „Bildadresse kopieren“ und hier einfügen. Eine Produktseite geht auch, dann wird ihr Bild geholt.</p>
  <div class="acts" style="margin:0 0 10px">${q?`<a class="btn sm" href="https://www.google.com/search?tbm=isch&q=${encodeURIComponent(q)}" target="_blank" rel="noopener">In Google Bilder suchen</a>`:''}<label class="btn sm symfile">Bild-Datei wählen<input type="file" accept="image/*" id="symfile"></label></div>
  <span class="inrow"><input id="symurl" placeholder="Bildadresse oder Produktseite einfügen (oder Bild einfügen)" autocomplete="off" inputmode="url" autocapitalize="off" spellcheck="false" aria-label="Bildadresse"><button type="button" class="btn sm y" data-act="symurl">Übernehmen</button></span>
  <div id="symres"></div>
  <div class="acts" style="margin-top:10px"><button type="button" class="btn sm" data-act="symclose">Fertig</button></div>`;
  if(man)symFromPage(man).then(l=>{const el=$('#symman');if(el)el.innerHTML=symCand(l)||'<p class="meta">Auf dieser Seite wurde kein Bild gefunden.</p>'});
  if(q)symWikimedia(q).then(async l=>{if(!l.length&&q.split(' ').length>1)l=await symWikimedia(q.split(' ').slice(-2).join(' '));const el=$('#symwm');if(el)el.innerHTML=symCand(l)||'<p class="meta">Nichts Passendes gefunden.</p>'});
}
function cleanImgUrl(u){u=u.trim();if(u&&!/^https?:\/\//i.test(u))u='https://'+u;
  try{const x=new URL(u);const g=x.searchParams.get('imgurl')||x.searchParams.get('mediaurl');if(g&&/google|bing/.test(x.hostname))return g}catch(e){return ''}return u}
async function symFromInput(){
  const inp=$('#symurl');if(!inp)return;const u=cleanImgUrl(inp.value);if(!safeUrl(u))return toast('Bitte eine gültige Adresse einfügen.');
  if(isImgUrl(u)){symSet(u);inp.value='';return toast('Symbolbild übernommen')}
  // könnte trotzdem ein Bild sein: probeweise laden, sonst als Produktseite behandeln
  const ok=await new Promise(res=>{const i=new Image();i.referrerPolicy='no-referrer';i.onload=()=>res(i.naturalWidth>0);i.onerror=()=>res(false);i.src=u;setTimeout(()=>res(false),6000)});
  if(ok){symSet(u);inp.value='';return toast('Symbolbild übernommen')}
  $('#symres').innerHTML='<p class="meta">Bild der Seite wird gesucht …</p>';
  const l=await symFromPage(u);$('#symres').innerHTML=l.length?'<p class="meta">Gefunden – zum Übernehmen antippen:</p>'+symCand(l):'<p class="meta">Auf dieser Seite wurde kein Bild gefunden. Bitte direkt die Bildadresse kopieren.</p>';fillThumbs($('#symres'));
}
async function symUpload(file){
  if(!file||!/^image\//.test(file.type||''))return toast('Bitte ein Bild wählen.');
  if(!photosOk)return toast('Bilder hochladen geht erst mit fotos.sql in Supabase.');
  toast('Bild wird hochgeladen …');
  try{const blob=await shrink(file,800,0.85),path='symbol/'+uuid()+'.jpg';
    const up=await sb.storage.from(BUCKET).upload(path,blob,{contentType:'image/jpeg',upsert:false});if(up.error)throw up.error;
    photoUrls[path]=URL.createObjectURL(blob);symSet('sb:'+path);toast('Symbolbild übernommen')}
  catch(e){toast('Bild konnte nicht hochgeladen werden: '+(dbErr(e)))}
}
function symBlock(it){
  return `<div class="l w symedit"><span>Symbolbild</span><div class="symbox"><span class="symprev" id="symprev">${it.image?symHtml(it.image,'symimg'):'<span class="meta">Kein Bild</span>'}</span>
  <span class="acts"><button type="button" class="btn sm" data-act="symsearch">Bild suchen</button><button type="button" class="btn sm" data-act="symclear" ${it.image?'':'hidden'}>Entfernen</button></span></div>
  <input type="hidden" id="f-image" value="${esc(it.image||'')}"><div id="sympick" class="sympick" hidden></div>
  ${imgOk?'':'<small class="hint">Wird erst gespeichert, wenn symbolbild.sql in Supabase ausgeführt wurde.</small>'}</div>`;
}

/* ---------- Panel ---------- */
function openPanel(html){$('#panel').innerHTML=html;fillThumbs($('#panel'));$('#ov').classList.add('on');if(isNeu())compactActs($('#panel'));document.body.style.overflow='hidden';const f=$('#panel').querySelector('input,button');f&&f.focus()}
function closePanel(){$('#ov').classList.remove('on');document.body.style.overflow='';openId=null;rcptCtx=null}
function qrSvg(text){try{if(typeof qrcode!=='function')return '';const q=qrcode(0,'M');q.addData(text);q.make();return q.createSvgTag({cellSize:4,margin:0,scalable:true})}catch(e){return ''}}
/* ---------- Code scannen und Massenscan: Seriennummern vorhandenen Produkten zuweisen (keine neuen Produkte) ---------- */
// gleiche Produkte (gleicher Katalogeintrag bzw. Name/Marke/Typ), die noch keine eigene Seriennummer haben (leer oder mehrfach vergeben)
function massTargets(it){
  if(!it||isBulk(it))return [];
  const g=items.filter(i=>!i.retired&&!isBulk(i)&&gKey(i)===gKey(it)),cnt=new Map();
  g.forEach(i=>{const k=low((i.serial||'').trim());if(k)cnt.set(k,(cnt.get(k)||0)+1)});
  const need=i=>!(i.serial||'').trim()||cnt.get(low(i.serial.trim()))>1;
  return g.filter(need).sort((a,b)=>(a.id===it.id?-1:b.id===it.id?1:0)||String(a.tag).localeCompare(String(b.tag),'de',{numeric:true}))}
function codeTaken(code,exceptId){const m=findCodes(code).filter(i=>i.id!==exceptId);return m.find(i=>(i.serial||'').trim()&&findCodes(code).length===1)||m.find(i=>low(i.tag)===low(parseCode(code).raw))||null}
async function assignSerial(it,code){
  const pc=parseCode(code),sn=(pc.serial||pc.raw||'').trim();if(!sn)return false;
  const other=items.find(i=>i.id!==it.id&&!isBulk(i)&&gKey(i)===gKey(it)&&low((i.serial||'').trim())===low(sn)&&massTargets(it).every(x=>x.id!==i.id));
  if(other){toast('Seriennummer '+sn+' ist schon vergeben ('+(whereText(other)||other.name)+').');return false}
  const n={...it,serial:sn};if(!n.tag)n.tag=pc.raw;if(!n.made&&pc.mfg)n.made=pc.mfg;if(!n.batch&&pc.batch)n.batch=pc.batch;
  await saveItem(n);return true}
function codeScan(id){
  const it=items.find(i=>i.id===id);if(!it)return;
  startCamera(async code=>{const cur=items.find(i=>i.id===id);if(!cur)return;const pc=parseCode(code);
    const hit=findCodes(code).find(i=>i.id!==id&&low(i.tag)===low(pc.raw));if(hit){toast('Dieser Code gehört schon zu „'+hit.name+'“.');return showItem(id)}
    const sn=(pc.serial||pc.raw).trim(),n={...cur};
    if(!(cur.serial||'').trim()||massTargets(cur).some(x=>x.id===id)||confirm('Seriennummer „'+cur.serial+'“ durch „'+sn+'“ ersetzen?'))n.serial=sn;
    if(!n.tag||n.tag===cur.serial||/-\d{2,3}$/.test(n.tag))n.tag=pc.raw;if(!n.made&&pc.mfg)n.made=pc.mfg;if(!n.batch&&pc.batch)n.batch=pc.batch;
    await saveItem(n);toast('✓ Gespeichert: '+n.serial);showItem(id)});
}
let massQ=[],massDone=new Set(),massTotal=0;
function massScan(ids){
  massQ=ids.slice();massDone=new Set();massTotal=ids.length;if(!massQ.length)return toast('Alle haben schon eine Seriennummer.');
  const hint=()=>{const nx=items.find(i=>i.id===massQ[0]);$('#camhint').textContent=`Massenscan: ${massDone.size} von ${massTotal} zugewiesen. `+(nx?`Jetzt Seriennummer für „${nx.name}“${nx.tag?' ('+nx.tag+')':''} scannen.`:'')};
  startCamera(async code=>{
    const pc=parseCode(code),sn=low((pc.serial||pc.raw).trim());
    if([...massDone].some(id=>low((items.find(i=>i.id===id)?.serial||'').trim())===sn))return; // gerade eben zugewiesen: gleiche Nummer nochmal im Bild
    const id=massQ[0],it=items.find(i=>i.id===id);if(!it){massQ.shift();return hint()}
    if(await assignSerial(it,code)){massQ.shift();massDone.add(id);if(navigator.vibrate)navigator.vibrate(80);toast('✓ '+massDone.size+'/'+massTotal+': '+(pc.serial||pc.raw));
      if(!massQ.length){closeCam();toast('Fertig: '+massDone.size+' Seriennummern zugewiesen.');render();if(openId)showItem(openId);return}}
    hint()},true);
  setTimeout(hint,400);
}
function showItem(id){
  const it=items.find(i=>i.id===id);if(!it)return closePanel();openId=id;
  const s=status(it), h=(it.inspections||[]).slice().sort((a,b)=>a.date<b.date?1:-1);
  const ms=massTargets(it);
  openPanel(`<div class="ph"><h3>${esc(it.name)}</h3><button class="btn sm" data-act="close" aria-label="Schließen">Schließen</button></div><div class="pb">
  ${canEditItem(it)?`<div class="topacts"><button class="btn pri need2" data-edit="${esc(it.id)}">✎ Bearbeiten</button><button class="btn need2" data-codescan="${esc(it.id)}">Code / Seriennr. scannen</button>${ms.length>1?`<button class="btn y need2" data-massscan="${esc(it.id)}">Massenscan: ${ms.length} ohne Seriennr.</button>`:''}</div>`:''}
  ${itImg(it)?`<div class="symshow">${symHtml(itImg(it),'symbig')}</div>`:''}
  <div class="tag"><div class="qr">${qrSvg(appLink(it))}</div><div><b>${esc(it.category)}</b><code>${esc(it.tag||it.serial)}</code><p style="margin:8px 0 0">${s.due?'Nächste Prüfung '+fmt(s.due):esc(s.t)}</p></div></div>
  <p style="margin:16px 0 0">${pill(s)}${isTransit(it)?' <span class="pill p-new">Unterwegs</span>':it.transferId?' <span class="pill p-lent">Verliehen</span>':''}</p>
  ${itemXferBox(it)}${putBox(it)}${setBox(it)}
  ${isBulk(it)?`<div class="facts" style="margin-bottom:10px"><div><span>Bestand</span><b class="qbig">${it.qty} Stück</b></div></div>${canSplit(it)&&it.qty>0?`<div class="note bulknote"><b>Mengenartikel:</b> ${it.qty} Stück, nicht einzeln erfasst.<div class="setacts"><button class="btn sm pri" data-take="${esc(it.id)}">Einzelne herausnehmen / verschieben</button><button class="btn sm" data-split="${esc(it.id)}">Alle ${it.qty} einzeln erfassen</button></div></div>`:''}${qtyForm(it)}`:''}
  <div class="facts">${[['Hersteller',it.maker],['Modell',it.model],['Seriennummer',it.serial],['Charge',it.batch],[it.personId?'Bei Person':'Ort',whereText(it).replace(/^Person: /,'')],['Erstnutzung',fmt(it.firstUse)],['Herstellung',it.made?fmtMon(it.made):''],['Lebensdauer',lifeText(it.life)],['Lebensdauer bis',it.expiry?fmt(it.expiry):it.life===0?'unbegrenzt':''],['Prüfintervall',(it.interval||12)+' Monate'],['Letzte Prüfung',last(it)?fmt(last(it).date):'–']].map(([k,v])=>`<div><span>${k}</span><b>${esc(v||'–')}</b></div>`).join('')}</div>
  ${it.notes?`<p style="margin:-6px 0 20px">${esc(it.notes)}</p>`:''}
  ${canEditItem(it)?'':`<p class="note">Nur ansehen: Dieses Produkt liegt in ${esc(whereText(it)||'einem anderen Standort')}. Ändern können es die Verantwortlichen dort.</p>`}
  <div class="acts${canEditItem(it)?'':' ro'}">${it.retired?'':`<button class="btn pri need2" data-insp="${esc(it.id)}">Prüfung durchführen</button>`}${it.image?'':`<button class="btn need2" data-symfor="${esc(it.id)}">Symbolbild suchen</button>`}${it.placeId&&!it.personId?`<button class="btn" data-place="${esc(it.placeId)}">Ort anzeigen</button>`:''}${it.personId?`<button class="btn" data-person="${esc(it.personId)}">Person anzeigen</button>`:''}${safeUrl(it.manual)?`<a class="btn" href="${esc(it.manual)}" target="_blank" rel="noopener">Gebrauchsanleitung</a>`:''}${it.retired||it.transferId?'':`<button class="btn need3" data-tobasket="${esc(it.id)}">Ausgeben / Zuweisen</button>`}<button class="btn need3" data-dup="${esc(it.id)}">Weiteres gleiches Produkt</button><button class="btn" data-copy="${esc(appLink(it))}" data-copymsg="Link kopiert">Link kopieren</button>${'NDEFReader' in window?`<button class="btn need2" data-nfcw="${esc(it.id)}">NFC-Chip beschreiben</button>`:''}<button class="btn" data-act="printitem" data-id="${esc(it.id)}">Etikett drucken</button><button class="btn need3" data-retire="${esc(it.id)}">${it.retired?'Reaktivieren':'Ausmustern'}</button></div>${canEditItem(it)?`<div class="delzone need3 ed"><button class="btn danger sm" data-delask="${esc(it.id)}">Produkt endgültig löschen</button></div>`:''}
  ${photoSection(it)}
  <details class="nfchelp"><summary>NFC-Chip oder QR-Etikett für dieses Produkt</summary>
  <p>Der QR-Code oben und ein NFC-Chip mit diesem Link öffnen das Produkt direkt im Prüfbuch, auch mit der normalen Handykamera oder beim iPhone ohne Knopf.</p>
  <p class="lnk">${esc(appLink(it))}</p>
  <p>${'NDEFReader' in window?'<b>Android:</b> „NFC-Chip beschreiben“ antippen und den Chip an die Rückseite halten.':'<b>iPhone:</b> „Link kopieren“, dann in der kostenlosen App <i>NFC Tools</i>: Schreiben → Datensatz hinzufügen → URL/URI → Link einfügen → Schreiben, Chip ans Handy halten.'}</p>
  <p>Für Metallteile „On-Metal“-Chips (NTAG213/215/216) verwenden.</p><p><a href="nfc.html">Ausführliche NFC-Anleitung öffnen →</a></p></details>
  <h3 style="font-size:20px;margin-bottom:14px">Prüfhistorie</h3>
  ${h.length?`<ul class="hist">${h.map(x=>{const m=Object.values(x.checks||{}).filter(v=>v==='bad').length;return `<li><b class="nowrap">${fmt(x.date)}</b> <span class="pill p-${esc(x.result)}">${esc(RES[x.result]||x.result)}</span><p>${esc(x.by||'Unbekannt')}${m?' · '+m+' Mangel'+(m>1?'punkte':'punkt'):''}${x.notes?' · '+esc(x.notes):''}</p>${(()=>{const ph=photos.filter(q=>q.inspection_id===x.id);return ph.length?`<div class="pgrid sm">${ph.map(thumb).join('')}</div>`:''})()}</li>`}).join('')}</ul>`:'<div class="empty">Noch keine Prüfung. Vor der ersten Nutzung prüfen.</div>'}
  <h3 style="font-size:20px;margin:22px 0 14px">Verlauf: Ort und Person</h3><div id="moves"><p class="sub" style="margin:0">Wird geladen …</p></div>
  </div>`);
  fillThumbs($('#panel'));loadMoves(it.id);
}
function editForm(it,code,tpl,cat){
  clearPend('edit');
  const n=!it,pc=parseCode(code||'');it=it||{id:uuid(),name:'',maker:'',model:pc.ref,serial:pc.serial,tag:pc.raw,batch:pc.batch,category:'',placeId:null,personId:null,firstUse:ds(today()),expiry:pc.expiry,interval:12,notes:'',retired:false,made:pc.mfg,life:null,manual:'',image:'',inspections:[]};
  if(n&&tpl)['name','maker','model','category','placeId','personId','batch','interval','life','lifeFrom','manual','image','catalogId'].forEach(k=>it[k]=tpl[k]);
  if(!cat&&it.catalogId)cat=catById(it.catalogId);
  if(!it.firstUse&&!isBulk(it))it={...it,firstUse:ds(today())}; // Erstnutzung: heute vorbelegen, änderbar
  if(n&&cat&&!tpl)Object.assign(it,{catalogId:cat.id,name:cat.name,maker:cat.maker||'',model:cat.model||'',category:cat.category||'Sonstiges',interval:cat.interval_months||12,life:cat.life_years??null,lifeFrom:cat.life_from==='use'?'use':'made',manual:cat.manual_url||'',image:cat.image_url||''});
  const F=(k,l,t='text',w='')=>`<label class="l ${w}">${l}${SUG.includes(k)?`<span class="sugw"><input id="f-${k}" type="text" value="${esc(it[k])}" data-sug="${k}" autocomplete="off"${k==='category'?' placeholder="z. B. Karabiner"':''}></span>`:`<input id="f-${k}" type="${t}" value="${esc(it[k])}"${t==='number'?' min="1" max="60"':''}>`}</label>`;
  openPanel(`<div class="ph"><h3>${n?'Neue Ausrüstung':'Bearbeiten'}</h3><button class="btn sm" data-act="close">Abbrechen</button></div><form class="pb" id="editf" data-id="${esc(it.id)}" data-new="${n}" data-cat="${esc(cat?cat.id:'')}">
  <div class="f">${cat?catCard(cat)+['name','category','maker','model'].map(k=>`<input type="hidden" id="f-${k}" value="${esc(it[k])}">`).join(''):F('name','Bezeichnung *','text','w')+F('category','Kategorie')+F('maker','Hersteller')+F('model','Modell / Artikelnummer')}${F('serial',isBulk(it)?'Seriennummer':'Seriennummer *').replace(/(<input id="f-serial"[^>]*>)/,'<span class="inrow">$1<button type="button" class="btn sm" data-act="ocrserial" title="Seriennummer mit der Kamera lesen">Kamera</button></span>')}${qtyOk?qtyBlock(it,n):''}${n?multiBlock():''}<label class="l">Etikett-Code (QR/Data-Matrix/NFC)<span class="inrow"><input id="f-tag" type="text" value="${esc(it.tag)}"><button type="button" class="btn sm" data-act="formscan">Scannen</button></span></label>${F('batch','Charge')}${locBlock(it)}${F('firstUse','Erstnutzung','date')}<label class="l">Produktionsdatum (Monat / Jahr)<input id="f-made" type="month" value="${esc((it.made||'').slice(0,7))}" placeholder="MM/JJJJ"><small class="hint" id="f-madehint">${n&&pc.mfg&&it.made===pc.mfg?'Aus '+esc(pc.mfgSrc)+' gelesen, bitte prüfen':'Steht meist auf dem Etikett'}</small></label>
  <label class="l">Lebensdauer zählt ab<select id="f-lfrom"><option value="made" ${it.lifeFrom!=='use'?'selected':''}>Herstellung</option><option value="use" ${it.lifeFrom==='use'?'selected':''}>Erstnutzung (max. ${storeY} J. Lagerung)</option></select>${lfOk?'':'<small class="hint">Wird erst gespeichert, wenn lebensdauer-erstnutzung.sql ausgeführt ist.</small>'}</label>
  <label class="l">Lebensdauer (Jahre)<span class="sugw"><input id="f-life" type="text" inputmode="text" value="${esc(lifeStr(it.life))}" data-sug="life" autocomplete="off" placeholder="z. B. 10 oder unbegrenzt"></span></label>
  <label class="l">Lebensdauer bis<input id="f-expiry" type="date" value="${esc(it.expiry)}"><small class="hint" id="f-exphint">&nbsp;</small></label>${F('interval','Prüfintervall (Monate)','number')}
  ${cat?`<input type="hidden" id="f-manual" value="${esc(it.manual)}"><input type="hidden" id="f-image" value="${esc(it.image||'')}">`:`<label class="l w">Gebrauchsanleitung / Herstellerseite (Link)<input id="f-manual" type="text" inputmode="url" autocapitalize="off" spellcheck="false" value="${esc(it.manual)}" placeholder="https://…" autocomplete="off"></label>
  ${symBlock(it)}`}
  ${lifeOk?'':'<p class="hint w" style="grid-column:1/-1">Hinweis: Herstelldatum, Lebensdauer und Anleitung werden erst gespeichert, wenn lebensdauer.sql in Supabase ausgeführt wurde.</p>'}
  <label class="l w">Notizen<textarea id="f-notes" rows="3">${esc(it.notes)}</textarea></label></div>
  <p class="l" style="margin:16px 0 6px;font-weight:600;font-size:14px">Fotos${n?'':' hinzufügen'}</p>${pendBox('edit')}
  <p id="ferr" style="color:var(--bad)" hidden></p>
  <div class="acts" style="margin-top:18px"><button class="btn pri">Speichern</button></div></form>`);
  $('#editf').dataset.ivauto=n&&!tpl?'1':'';fillThumbs($('#panel'));
  {const L=it.life;$('#editf').dataset.expauto=!it.expiry||(L>0&&lifeEnd(it.made,it.firstUse,L,it.lifeFrom)===it.expiry)?'1':'';recalcExpiry(true)}
  if(n&&(tpl||cat)){$('#f-serial').focus();return}
  if(cat)return;
  if(n&&it.model)applyTemplate('model',it.model,true);
  $('#f-name').focus();
}
function multiBlock(){
  return `<div class="l multibox" id="f-multiw"><label class="l" style="margin:0">Anzahl gleiche Produkte<input id="f-cnt" type="number" min="1" max="500" step="1" inputmode="numeric" value="1"></label><small class="hint">Bei mehr als 1 wird jedes Stück ein eigenes Produkt: einzeln verschiebbar, ausgebbar und prüfbar. Die Seriennummer oben gilt für alle.</small>
  <label class="l" id="f-snw" hidden style="margin-top:6px">Nur wenn die Seriennummern verschieden sind: eine pro Zeile<textarea id="f-sns" rows="4" placeholder="Leer lassen: alle bekommen die Seriennummer von oben. Ist auch die leer, später per Massenscan zuweisen"></textarea><button type="button" class="btn sm" data-act="ocrsns" style="margin-top:6px">Nummern mit der Kamera lesen</button><small class="hint" id="f-snhint"></small></label></div>`;
}
function multiUpd(){const c=parseInt($('#f-cnt')?.value,10)||1,w=$('#f-snw');if(!w)return;w.hidden=c<2;
  const L=($('#f-sns').value||'').split(/\n/).map(x=>x.trim()).filter(Boolean).length,h=$('#f-snhint');
  h.textContent=!L?'':L===c?L+' Seriennummern, passt.':L===1?'Diese Seriennummer gilt für alle '+c+'.':L>c?L+' Seriennummern, aber Anzahl '+c+'.':L+' von '+c+' eingetragen. Die restlichen bekommen die Seriennummer von oben, ist sie leer, bleiben sie ohne Nummer (später per Massenscan zuweisen).'}
function qtyBlock(it,n){
  const b=isBulk(it);
  if(lvl()<3)return b?`<div class="l"><span>Bestand</span><b style="font-weight:400">${it.qty} Stück</b><small class="hint">Über Zubuchen / Entnehmen ändern.</small></div>`:'';
  return `<div class="l qtybox"><label class="chk1" style="margin-top:0"><input type="checkbox" id="f-isqty" ${b?'checked':''}> Mengenartikel</label><small class="hint">Nur für Verbrauchsmaterial ohne Seriennummer (z. B. Handschuhe). Seile, Gurte usw. besser mit „Anzahl gleiche Produkte“ anlegen: dann ist jedes einzeln verschiebbar.</small>
  <label class="l" id="f-qtyw" ${b?'':'hidden'} style="margin-top:6px">Bestand (Stück)<input id="f-qty" type="number" min="0" step="1" inputmode="numeric" value="${b?it.qty:''}" placeholder="0"></label></div>`;
}
/* ---- Vorschläge aus bestehenden Einträgen ---- */
const SUG=['name','maker','model','category','batch'];
function sugVals(k){const m=new Map();
  items.forEach(i=>{const v=(k==='life'?lifeStr(i.life):String(i[k]||'')).trim();if(!v)return;const key=v.toLowerCase(),e=m.get(key);if(e)e.n++;else m.set(key,{v,n:1})});
  if(k==='person')return people.map(p=>p.name).sort((a,b)=>a.localeCompare(b,'de'));
  if(k==='borrower'||k==='supplier'){const c=new Map();const add=v=>{v=String(v||'').trim();if(v)c.set(v.toLowerCase(),v)};if(k==='borrower'){xfers.filter(t=>t.kind==='loan').forEach(t=>add(t.borrower));people.forEach(p=>add(p.name))}else{xfers.filter(t=>t.kind==='receipt').forEach(t=>add(t.supplier));items.forEach(i=>add(i.maker))}return [...c.values()].sort((a,b)=>a.localeCompare(b,'de'))}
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
  if(inp.id==='f-person')syncPPlace();
  inp.focus()}
/* Lebensdauer bis = Herstelldatum + Jahre (nur solange nicht von Hand eingetragen) */
function recalcExpiry(init){const f=$('#editf');if(!f)return;const h=$('#f-exphint'),made=parseMon($('#f-made').value)||'',L=parseLife($('#f-life').value),from=$('#f-lfrom')?.value||'made',first=$('#f-firstUse')?.value||'';
  const end=lifeEnd(made,first,L,from);
  if(f.dataset.expauto==='1'){if(L===0)$('#f-expiry').value='';else if(end)$('#f-expiry').value=end}
  const auto=f.dataset.expauto==='1',cap=made?addYears(made,storeY):'';
  h.textContent=!auto?'Von Hand eingetragen':L===0?'Keine feste Lebensdauer':!(L>0)?'Wird automatisch berechnet':from==='use'?(!end?'Erstnutzung oder Herstellung fehlt noch':first&&(!cap||first<=cap)?'Berechnet: Erstnutzung + '+L+' Jahre':'Berechnet: Herstellung + '+storeY+' J. Lagerung + '+L+' Jahre'):made?'Berechnet: Herstellung + '+L+' Jahre':'Herstelldatum fehlt noch'}
/* gleiche Bezeichnung oder Artikelnummer wie ein bestehendes Produkt: leere Felder übernehmen */
function applyTemplate(k,v,quiet){const f=$('#editf');if(!f||!v)return;const lv=v.trim().toLowerCase();
  const src=[...items].reverse().find(i=>i.id!==f.dataset.id&&String(i[k]||'').trim().toLowerCase()===lv);if(!src)return;
  const done=[];['name','maker','model','category','manual'].forEach(x=>{const el=$('#f-'+x);if(el&&!el.value.trim()&&src[x]){el.value=src[x];done.push(x)}});
  if($('#f-image')&&!$('#f-image').value&&src.image){symSet(src.image);done.push('image')}
  if(!$('#f-life').value.trim()&&src.life!=null){$('#f-life').value=lifeStr(src.life);if($('#f-lfrom'))$('#f-lfrom').value=src.lifeFrom||'made';done.push('life');recalcExpiry()}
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
  <h3 style="font-size:18px;margin:22px 0 0">Ergebnis</h3>
  <div class="res" id="resb"></div>
  ${lvl()>=3?'<label class="chk1" id="gretw" hidden><input type="checkbox" id="gret"> Produkt gleich ausscheiden (ausmustern)</label>':''}
  ${guideBox()}
  <label class="l w">Bemerkungen<textarea id="i-notes" rows="3" placeholder="Befund, Maßnahmen …"></textarea></label>
  <p style="margin:16px 0 6px;font-weight:600;font-size:14px">Fotos (z. B. von Mängeln)</p>${pendBox('insp')}
  <div class="acts" style="margin-top:18px"><button class="btn pri">Prüfung speichern</button></div></form>`);
  drawInsp();
}
/* Sammelprüfung: gleiche Checkliste und gleiches Ergebnis für mehrere Produkte auf einmal */
const groupable=i=>!i.retired&&!i.transferId&&canEditItem(i);
function ginspSrc(src){
  if(src==='sel')return {its:[...sel].map(id=>items.find(i=>i.id===id)).filter(Boolean),title:'ausgewählte Produkte',back:'data-act="close"'};
  if(String(src).startsWith('person:')){const id=src.slice(7);return {its:itemsOf(id),title:personName(id),back:`data-person="${esc(id)}"`}}
  return {its:itemsAt(src),title:placeById(src)?.name||'',back:`data-place="${esc(src)}"`};
}
function groupInspForm(src){
  const S=ginspSrc(src),placeId=src;
  const its=S.its.filter(groupable).sort((a,b)=>a.name.localeCompare(b.name,'de')||String(a.tag).localeCompare(String(b.tag),'de',{numeric:true}));
  if(!its.length)return toast('Hier gibt es nichts zu prüfen.');
  const onlyNew=its.some(i=>status(i).k==='new');
  insp={group:src,checks:Object.fromEntries(CHECKS.map((c,i)=>['c'+i,'ok'])),result:'pass'};
  const me=user?.user_metadata?.name||ls.get('pb.by')||user?.email||'';
  openPanel(`<div class="ph"><h3>${onlyNew?'Erstprüfung':'Sammelprüfung'}: ${esc(S.title)}</h3><button class="btn sm" ${S.back}>Zurück</button></div><form class="pb" id="ginspf">
  <p class="sub" style="margin:0 0 10px">Die Prüfung wird für jedes angekreuzte Produkt einzeln eingetragen, mit demselben Ergebnis. Beispiel: 9 Produkte anhaken → „Bestanden“ speichern. Danach das 1 Produkt → „Nicht bestanden“ und ausscheiden.</p>
  <div class="h3row"><h3 style="font-size:18px;margin:8px 0 6px">Produkte (<span id="gin">0</span>)</h3><span><button type="button" class="btn sm" data-gall="1">Alle</button> <button type="button" class="btn sm" data-gall="0">Keine</button></span></div>
  <div class="glist">${its.map(i=>{const s0=status(i);return `<label class="row gl"><input type="checkbox" class="gichk" value="${esc(i.id)}" ${!onlyNew||s0.k==='new'?'checked':''}><span>${esc(i.name)}<span class="meta">${esc([sn(i),i.tag&&i.tag!==i.serial?i.tag:''].filter(Boolean).join(' · '))}</span></span><span class="pill p-${esc(s0.k)}">${esc(s0.t)}</span></label>`}).join('')}</div>
  <div class="f" style="margin-top:14px"><label class="l">Prüfdatum<input type="date" id="i-date" value="${ds(today())}" max="${ds(today())}"></label><label class="l">Sachkundige Person<input id="i-by" value="${esc(me)}" placeholder="Name"></label></div>
  <h3 style="font-size:18px;margin:22px 0 0">Ergebnis</h3>
  <div class="res" id="resb"></div>
  ${lvl()>=3?'<label class="chk1" id="gretw" hidden><input type="checkbox" id="gret" checked> Nicht bestandene Produkte gleich ausscheiden (ausmustern)</label>':''}
  ${guideBox()}
  <label class="l w">Bemerkungen<textarea id="i-notes" rows="3" placeholder="Befund, Maßnahmen …"></textarea></label>
  <div class="acts" style="margin-top:18px"><button class="btn pri" id="gigo">Prüfung speichern</button></div></form>`);
  drawInsp();ginspCount();
}
function ginspCount(){const n=document.querySelectorAll('.gichk:checked').length;$('#gin').textContent=n;$('#gigo').textContent=n===1?'Prüfung für 1 Produkt speichern':'Prüfung für '+n+' Produkte speichern';$('#gigo').disabled=!n}
async function groupInspSave(f){
  const ids=[...document.querySelectorAll('.gichk:checked')].map(x=>x.value).filter(id=>items.some(i=>i.id===id));
  if(!ids.length)return toast('Bitte mindestens ein Produkt ankreuzen.');
  const by=$('#i-by').value.trim();if(!by){$('#i-by').focus();return toast('Bitte sachkundige Person angeben')}
  ls.set('pb.by',by);
  const base={date:$('#i-date').value||ds(today()),by,result:insp.result,notes:$('#i-notes').value.trim(),checks:{...insp.checks}};
  const recs=ids.map(id=>[id,{...base,id:uuid()}]);
  const btn=$('#gigo');btn.disabled=true;
  const {error}=await sb.from(T_INSP).insert(recs.map(([id,r])=>inspRow(r,id)));
  if(error){btn.disabled=false;toast(dbErr(error));return loadAll()}
  recs.forEach(([id,r])=>{const i=items.findIndex(x=>x.id===id);if(i>=0)items[i]={...items[i],inspections:[...(items[i].inspections||[]),r]}});
  let rt=0;if(base.result==='fail'&&$('#gret')?.checked&&lvl()>=3){const {error:e2}=await sb.from(T_ITEMS).update({retired:true}).in('id',ids);if(e2)toast(dbErr(e2));else{rt=ids.length;items=items.map(i=>ids.includes(i.id)?{...i,retired:true}:i)}}
  render();toast((ids.length===1?'1 Produkt':ids.length+' Produkte')+' geprüft: '+RES[base.result]+(rt?', ausgeschieden':''));
  const g=insp.group;if(g==='sel'){sel.clear();render();closePanel()}else if(String(g).startsWith('person:'))showPerson(g.slice(7));else showPlace(g);
}
// Checkliste nur als Leitfaden: aufklappbar, einzelne Mängel optional markieren
function guideBox(){return `<details class="guide"><summary>Leitfaden für die Prüfung${insp.group?'':' · einzelne Mängel markieren (optional)'}</summary><div id="checks"></div></details>`}
function drawInsp(){
  $('#checks').innerHTML=CHECKS.map((c,i)=>{const v=insp.checks['c'+i];return `<div class="chk"><span>${c}</span><span class="seg">${[['ok','OK'],['bad','Mangel'],['na','n. a.']].map(([k,t])=>`<button type="button" class="${k}" data-chk="c${i}" data-v="${k}" aria-pressed="${v===k}">${t}</button>`).join('')}</span></div>`}).join('');
  $('#resb').innerHTML=Object.entries(RES).map(([k,t])=>`<button type="button" class="p-${k}" data-res="${k}" aria-pressed="${insp.result===k}">${t}</button>`).join('');
}

/* ---------- Ortsauswahl (verknüpfte Auswahlfelder, beliebig viele Ebenen) ---------- */
// <div class="pp" data-pp="KEY" data-sel="ID"> – KEY unterscheidet mehrere Auswahlen auf einer Seite
function ppHtml(key,selId,opt={}){
  const chain=chainOf(selId).map(p=>p.id),md=maxDepth();let h='';
  for(let i=0;i<md;i++){
    const parent=i?chain[i-1]:null;if(i&&!parent)break;
    const ks=kids(parent).filter(p=>opt.all||placeVisible(p.id));if(i&&!ks.length&&lvl()<3)break;
    h+=`<label class="l ppl">${esc(levelName(i))}<select data-ppl="${i}"><option value="">${i?'– keine Angabe –':'– bitte wählen –'}</option>${ks.map(p=>`<option value="${esc(p.id)}"${p.id===chain[i]?' selected':''}>${esc(p.name)}</option>`).join('')}${lvl()>=3&&!opt.noNew&&(i||!limited())?`<option value="__new">+ ${esc(levelName(i))} neu anlegen …</option>`:''}</select></label>`;
  }
  return `<div class="pp" data-pp="${esc(key)}" data-cur="${esc(selId||'')}">${h}<div class="ppnew" hidden><span class="inrow"><input placeholder="Name" aria-label="Name des neuen Orts"><button type="button" class="btn sm y" data-ppadd="1">Anlegen</button><button type="button" class="btn sm" data-ppcancel="1">Abbrechen</button></span></div></div>`;
}
const ppEl=key=>document.querySelector(`.pp[data-pp="${key}"]`);
const ppValue=key=>ppEl(key)?.dataset.cur||null;
function ppSet(el,id){el.outerHTML=ppHtml(el.dataset.pp,id);const n=ppEl(el.dataset.pp);n&&n.dispatchEvent(new CustomEvent('ppchange',{bubbles:true}))}
function ppChange(sel){
  const el=sel.closest('.pp'),i=+sel.dataset.ppl,v=sel.value;
  if(v==='__new'){const b=el.querySelector('.ppnew');b.hidden=false;b.dataset.level=i;const inp=b.querySelector('input');inp.value='';inp.placeholder='Name: '+levelName(i);inp.focus();return}
  const chain=chainOf(el.dataset.cur).map(p=>p.id).slice(0,i);
  ppSet(el,v||chain[i-1]||'');
}
async function ppAdd(btn){
  const el=btn.closest('.pp'),b=el.querySelector('.ppnew'),i=+b.dataset.level,name=b.querySelector('input').value.trim();
  if(!name)return toast('Bitte einen Namen eingeben.');
  const parent=i?chainOf(el.dataset.cur).map(p=>p.id)[i-1]:null;
  const p=await createPlace(name,parent);if(p)ppSet(el,p.id);
}
async function createPlace(name,parent){
  const ex=kids(parent).find(p=>low(p.name)===low(name));if(ex)return ex;
  const row={id:uuid(),parent_id:parent||null,name};
  const {error}=await sb.from(T_PL).insert(row);
  if(error){toast(/Ebenen/.test(error.message||'')?error.message:/duplicate|23505/.test((error.code||'')+(error.message||''))?'Diesen Namen gibt es hier schon.':dbErr(error));return null}
  places.push(row);toast('„'+name+'“ angelegt');return row;
}
// Mehrere Ordner auf einmal: "Regal 1, Regal 2; Lager" oder Bereich "Fach 1-10" (auch "A1-A20")
function splitNames(t){const out=[];String(t||'').split(/[,;\n]+/).map(x=>x.trim()).filter(Boolean).forEach(x=>{
  const m=x.match(/^(.*?)(\d+)\s*[-–]\s*(?:\1)?(\d+)$/);
  if(m&&+m[3]>+m[2]&&+m[3]-+m[2]<200){const w=m[2].length>1&&m[2].startsWith('0')?m[2].length:0;for(let n=+m[2];n<=+m[3];n++)out.push(m[1]+(w?String(n).padStart(w,'0'):n))}else out.push(x)});
  return [...new Map(out.map(n=>[low(n),n])).values()]}
async function createPlaces(text,parent){
  const names=splitNames(text);if(!names.length)return false;
  if(names.length>1&&!confirm(names.length+' Ordner anlegen?\n\n'+names.slice(0,12).join(', ')+(names.length>12?' … '+names[names.length-1]:'')))return false;
  if(names.length===1)return !!(await createPlace(names[0],parent));
  const have=new Set(kids(parent).map(p=>low(p.name))),rows=names.filter(n=>!have.has(low(n))).map(name=>({id:uuid(),parent_id:parent||null,name}));
  if(!rows.length){toast('Diese Ordner gibt es hier schon.');return false}
  const {error}=await sb.from(T_PL).insert(rows);
  if(error){toast(/Ebenen/.test(error.message||'')?error.message:/duplicate|23505/.test((error.code||'')+(error.message||''))?'Einen dieser Namen gibt es hier schon.':dbErr(error));return false}
  places.push(...rows);toast(rows.length+' Ordner angelegt'+(rows.length<names.length?' ('+(names.length-rows.length)+' gab es schon)':''));return true;
}
/* Personen gehören zu einem Standort / Ordner (pb_people.place_id) */
const PP_SQL='Für Personen-Standorte bitte supabase/personen-standort.sql in Supabase ausführen.';
const ppErr=e=>/place_id/.test((e&&e.message)||'');
// im Formular: bekannte Person gewählt -> deren Standort vorbelegen
function syncPPlace(){const n=$('#f-person')?.value.trim(),s0=$('#f-pplace');if(!s0||!n)return;const p=people.find(x=>low(x.name)===low(n));if(p&&p.place_id&&placeById(p.place_id))s0.value=p.place_id}
// Person mit eigenem Ordner (z. B. Gertschi → HQ › Beamte › Kost › K1): was in diesem Ordner liegt, ist ihr persönlich zugewiesen
const personFolder=p=>p&&p.place_id&&placeById(p.place_id)&&fixedKind(p.place_id)==='person'?p.place_id:null;
const personOfFolder=pid=>pid&&fixedKind(pid)==='person'?people.filter(x=>x.place_id===pid).sort((a,b)=>a.name.localeCompare(b.name,'de'))[0]||null:null;
const personItems=id=>{const p=personById(id),f=personFolder(p);return items.filter(i=>i.personId===id||(f&&!i.personId&&i.placeId&&subtree(f).has(i.placeId)))};
const holderOf=i=>{if(!i||i.personId||!i.placeId)return null;let q=placeById(i.placeId),n=0;while(q&&n++<12){if(fixedKind(q.id)==='person')return personOfFolder(q.id);q=q.parent_id&&placeById(q.parent_id)}return null};
const peopleAt=id=>{const S=subtree(id);return people.filter(p=>p.place_id&&S.has(p.place_id))};
// Standort einer Person: nur die Hauptstandorte (oberste Ebene); ein früher gewählter tieferer Ort bleibt sichtbar
const siteOptions=sel=>{const tops=kids(null),cur=sel&&placeById(sel);return tops.map(p=>`<option value="${esc(p.id)}"${p.id===sel?' selected':''}>${esc(p.name)}</option>`).join('')+(cur&&cur.parent_id?`<option value="${esc(sel)}" selected>${esc(pathText(sel))}</option>`:'')};
const personPlaceSel=(sid,sel,attrs)=>placePick(sid,sel||'',{empty:'– kein Standort –',all:true,attrs});
async function setPersonPlace(pid,place){
  const p=personById(pid);if(!p)return false;place=place||null;if((p.place_id||null)===place)return true;
  const {error}=await sb.from(T_PE).update({place_id:place}).eq('id',pid);
  if(error){toast(ppErr(error)?PP_SQL:dbErr(error));return false}
  p.place_id=place;return true;
}
async function ensurePerson(name,place){
  name=name.trim();if(!name)return null;
  const ex=people.find(p=>low(p.name)===low(name));if(ex){if(place!==undefined&&place&&!ex.place_id)await setPersonPlace(ex.id,place);return ex}
  const row={id:uuid(),name};if(place)row.place_id=place;
  let {error}=await sb.from(T_PE).insert(row);
  if(error&&ppErr(error)){delete row.place_id;({error}=await sb.from(T_PE).insert(row));if(!error)toast(PP_SQL)}
  if(error){toast(dbErr(error));return false}
  people.push(row);toast('Person „'+name+'“ angelegt'+(row.place_id?' ('+pathText(row.place_id)+')':''));return row;
}
/* Block „Wo ist das Produkt?“ im Formular */
function locBlock(it){
  const mode=it.personId?'person':'place';
  if(lvl()<3)return `<div class="l w"><span>Ort / Person</span><b style="font-weight:400">${esc(whereText(it)||'–')}</b><small class="hint">Ort und Person ändern nur Admins.</small></div>`;
  return `<fieldset class="loc w" id="locbox" data-mode="${mode}"><legend>Wo ist das Produkt?</legend>
  <div class="seg" role="group" aria-label="Ort oder Person"><button type="button" data-locmode="place" aria-pressed="${mode==='place'}">Lagerort</button>${mode==='person'?`<button type="button" data-locmode="person" aria-pressed="true">Persönlich zugewiesen (alt)</button>`:''}</div>
  <div class="locp" ${mode==='place'?'':'hidden'}>${ppHtml('f',it.placeId)}</div>
  <div class="locq" ${mode==='person'?'':'hidden'}><label class="l">Name der Person<span class="sugw"><input id="f-person" type="text" value="${esc(personName(it.personId))}" data-sug="person" autocomplete="off" placeholder="Name eingeben oder auswählen"></span></label><small class="hint">Neue Namen werden beim Speichern angelegt.</small>
  <label class="l" style="margin-top:8px">Die Person gehört zum Standort${personPlaceSel('f-pplace',personById(it.personId)?.place_id)}</label><small class="hint">Dort erscheint sie unter „Personen hier“.</small></div></fieldset>`;
}
async function readLoc(){
  const box=$('#locbox');if(!box)return {placeId:null,personId:null};
  if(box.dataset.mode==='person'){const n=$('#f-person').value.trim();if(!n)return {placeId:null,personId:null};const pl=$('#f-pplace')?.value||null;const p=await ensurePerson(n,pl);if(p===false)return false;if(p&&pl&&p.place_id!==pl)await setPersonPlace(p.id,pl);return {placeId:null,personId:p.id}}
  return {placeId:ppValue('f'),personId:null};
}

/* ---------- Rechte ---------- */
function applyLevel(){const b=document.body;[1,2,3,4].forEach(n=>b.classList.toggle('l'+n,lvl()>=n));applyEdit()}
async function loadRole(){
  const {data,error}=await sb.rpc('pb_me');
  if(error){setupMissing=/pb_me|function|schema cache|404/i.test((error.message||'')+(error.code||''));if(!setupMissing)toast(dbErr(error));role='none';return}
  setupMissing=false;role=data?.role||'none';owners=+data?.owners||0;
  if(role==='none'){const r=await sb.rpc('pb_request_access');if(!r.error)role=r.data||'pending'}
}
function showWait(){
  $('#app').hidden=true;$('#nav').hidden=true;$('#wait').hidden=false;
  $('#waitTitle').textContent=setupMissing?'Update noch nicht eingerichtet':role==='blocked'?'Zugang gesperrt':'Zugang wartet auf Freigabe';
  $('#waitText').textContent=setupMissing?'Die App wurde erweitert (Rechte, Orte, Personen). Ein Admin muss einmal supabase/rechte-orte.sql im Supabase SQL Editor ausführen. Danach hier „Erneut prüfen“ antippen.'
    :role==='blocked'?'Dein Zugang zum Prüfbuch wurde gesperrt. Bitte beim Gesamtadmin melden.'
    :'Du bist angemeldet als '+user.email+'. Der Gesamtadmin oder dein Standortverantwortlicher muss dich noch freischalten. Sobald das passiert ist, geht es hier automatisch weiter.';
}

/* ---------- Verwaltung: Orte, Personen, Team, Ebenen ---------- */
let admTab='orte';
function renderAdmin(){
  if(lvl()<3||!$('#v-verwaltung'))return;
  document.querySelectorAll('[data-admtab]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.admtab===admTab));
  const box=$('#adm');let h='';
  if(admTab==='orte'){

    h=`<p class="sub">Ebenen: ${levels.map((x,i)=>esc(levelName(i))).join(' › ')} › … – beliebig tief. Auf einen Ort tippen zum Anlegen von Unterordnern, Umbenennen, Verschieben, Löschen oder für das QR-Etikett.</p>
    ${limited()?`<p class="sub">Du verwaltest: <b>${esc(myPlacesText())}</b></p>`:`<form class="inrow addrow" id="addtop"><input id="addtopname" placeholder="Neuer ${esc(levelName(0))} (mehrere mit Komma)" aria-label="Name"><button class="btn pri sm">+ ${esc(levelName(0))}</button></form>`}
    ${role==='owner'&&places.some(x=>!x.parent_id&&fixedTop(x)&&structMissing(x))?`<div class="structbox"><b>Feste Ordnerstruktur</b><p class="hint" style="margin:6px 0 10px">Beamte (mit den Modulen 1–4 und den Personen A1–A30, B1–B30 … sowie Kost mit K1–K10), Einsatzfahrzeuge, Lager und Seiltechnikturm an jedem Standort anlegen. Vorhandenes bleibt erhalten.</p><button class="btn pri" data-act="buildall">Ordnerstruktur an allen Standorten anlegen</button></div>`:''}
    ${!limited()?`<details class="mgmt"><summary>Standard-Ordner für neue ${esc(levelName(0))}e</summary><form class="inrow" id="tplf"><input id="tplin" value="${esc(siteTpl.join(', '))}" aria-label="Standard-Ordner" placeholder="z. B. Beamte, Einsatzfahrzeuge, Lager"><button class="btn sm pri">Speichern</button></form><p class="hint">Mit Komma trennen. Werden bei jedem neuen ${esc(levelName(0))} automatisch angelegt. Bei bestehenden: ${esc(levelName(0))} öffnen → „Standard-Ordner ergänzen“.</p></details><details class="mgmt"><summary>Max. Lagerdauer vor Erstnutzung</summary><form class="inrow" id="storef"><input id="storein" type="number" min="1" max="30" value="${storeY}" aria-label="Jahre" style="max-width:90px"><span>Jahre</span><button class="btn sm pri">Speichern</button></form><p class="hint">Gilt für Produkte mit „Lebensdauer zählt ab Erstnutzung“: Liegt ein Produkt länger ungenutzt im Lager, zählt die Lebensdauer ab Herstellung + diese Jahre.</p></details>`:''}
    ${!limited()&&kids(null).filter(x=>!fixedTop(x)).length>1?`<details class="mgmt ordbox"${ordOpen?' open':''}><summary>Reihenfolge der ${esc(levelName(0))}e</summary>${kids(null).filter(x=>!fixedTop(x)).map((x,k,a)=>`<div class="row ordrow" style="grid-template-columns:minmax(0,1fr) auto auto"><span><b>${k+1}.</b> ${esc(x.name)}</span><button class="btn sm" data-ord="${esc(x.id)}" data-dir="-1" ${k?'':'disabled'} aria-label="nach oben">▲</button><button class="btn sm" data-ord="${esc(x.id)}" data-dir="1" ${k<a.length-1?'':'disabled'} aria-label="nach unten">▼</button></div>`).join('')}<p class="hint">Gilt für alle: Inventar, Verwaltung und alle Auswahllisten.</p></details>`:''}
    ${places.length?`<div class="treebar"><input type="search" id="treeq" placeholder="Ordner suchen …" value="${esc(treeQ)}" aria-label="Ordner suchen"><button class="btn sm" data-tog="__all1">Alle aufklappen</button><button class="btn sm" data-tog="__all0">Alle einklappen</button></div>`:''}
    <div id="ptree">${adminTree()||(places.length?'<p class="sub">Kein Ordner gefunden.</p>':'<div class="empty">Noch keine Orte angelegt.</div>')}</div>
    ${places.length?`<div class="acts" style="margin-top:18px"><button class="btn sm" data-act="printallplaces">QR-Etiketten aller Orte drucken</button></div>`:''}`;
  }else if(admTab==='katalog'){
    h=catAdmin();
  }else if(admTab==='personen'){
    const ps=[...people].sort((a,b)=>a.name.localeCompare(b.name,'de'));
    h=`<p class="sub">Personen, denen Ausrüstung persönlich zugewiesen ist.</p>
    <form class="addrow" id="addperson"><div class="inrow"><input id="addpersonname" placeholder="Name der Person" aria-label="Name"><button class="btn pri sm">+ Person</button></div><label class="l" style="margin-top:6px">Standort (optional)${personPlaceSel('addpersonplace','')}</label></form>
    ${ps.length?ps.map(p=>{const n=itemsOf(p.id).length;return `<div class="row" style="grid-template-columns:minmax(0,1fr) auto"><button class="nm" data-person="${esc(p.id)}">${esc(p.name)}<span class="meta">${p.place_id&&placeById(p.place_id)?esc(pathText(p.place_id)):'kein Standort'}</span></button><span class="cnt">${n} Produkt${n===1?'':'e'}</span></div>`}).join(''):'<div class="empty">Noch keine Personen.</div>'}`;
  }else if(admTab==='team'){
    const own=lvl()>=4,order={pending:0,owner:1,admin:2,issuer:3,editor:4,reader:5,blocked:6};
    // nach Rechten gruppiert, darin alphabetisch nach Nachnamen (letztes Wort des Namens, sonst E-Mail)
    const lastN=r=>{const n=(r.name||'').trim();return n?n.split(/\s+/).pop():(r.email||'').split('@')[0]};
    const rows=[...team].sort((a,b)=>(order[a.role]??9)-(order[b.role]??9)||lastN(a).localeCompare(lastN(b),'de',{sensitivity:'base'})||(a.name||a.email||'').localeCompare(b.name||b.email||'','de'));
    const tq=low(teamQ.trim()),shown=tq?rows.filter(r=>low([r.name,r.email,ROLE_T[r.role]].join(' ')).includes(tq)):rows;
    const groups=[];for(const r of shown){const g=groups[groups.length-1];if(g&&g.role===r.role)g.list.push(r);else groups.push({role:r.role,list:[r]})}
    h=`<p class="sub">${own?'Als Gesamtadmin vergibst du hier die Rechte.':'Rollen ändern kann nur der Gesamtadmin. Einladen kannst du für deine Standorte.'}</p>
    <div class="rolehelp"><div><b>Gesamtadmin</b> alles, dazu Rechte vergeben</div><div><b>Standortverantwortlicher</b> eigener Standort: Ordner, Personen, anlegen, löschen, ausgeben, einladen</div><div><b>Ausgabeberechtigter</b> ausgeben, zuweisen, verleihen, umlagern, prüfen</div><div><b>Einsatzbeamter</b> Produkte bearbeiten, prüfen, Fotos</div><div><b>Nur lesen</b> nur ansehen</div></div>
    ${inviteBox()}
    ${!owners&&lvl()===3?`<div class="note">Es gibt noch keinen Gesamtadmin. <button class="btn sm pri" data-act="claimowner">Ich übernehme die Rolle Gesamtadmin</button></div>`:''}
    ${rows.length>5?`<input type="search" id="teamq" class="teamq" value="${esc(teamQ)}" placeholder="Person suchen (Name, E-Mail) …" aria-label="Person suchen" autocomplete="off">`:''}
    <div id="teamlist">${groups.map(g=>`<details class="tgrp" data-tgrp="${esc(g.role)}"${teamShut.has(g.role)&&!tq?'':' open'}><summary><b>${esc(g.role==='pending'?'Wartet auf Freigabe':ROLE_T[g.role]||g.role)}</b><span class="meta"> · ${g.list.length}</span></summary>${g.list.map(r=>teamRow(r,own)).join('')}</details>`).join('')||`<div class="empty">${tq?'Niemand gefunden.':'Noch niemand.'}</div>`}</div>
    <p class="sub" style="margin-top:16px">Wer ohne Einladung registriert, erscheint hier als „Wartet auf Freigabe“.</p>
    ${own&&upOk?`<p class="sub">Standorte: Ist bei einer Person ein Standort eingetragen, bearbeitet sie nur Produkte dort (mit allen Unterorten) und bestätigt nur Lieferungen dorthin. ${hideSet.hide?'Andere Standorte sieht sie standardmäßig nicht.':'Alle anderen Standorte kann sie standardmäßig ansehen, aber nicht ändern.'} Bei jeder Person kannst du das unter „Andere Standorte“ abweichend festlegen. Ohne Eintrag: alle Standorte. Gesamtadmins dürfen immer alles.</p>
    <label class="chk1"><input type="checkbox" data-act="hideothers" ${hideSet.hide?'checked':''}> Standard: Beschränkte Personen sehen andere Standorte gar nicht</label>`:''}
    ${own&&!upOk&&loaded?'<p class="hint">Standorte je Person: dafür einmal mengen-standorte.sql in Supabase ausführen.</p>':''}`;
  }else if(admTab==='sicherung'){
    h=backupView();
  }else{
    {const nIn=Math.max(6,levels.length+2);h=`<p class="sub">Orte lassen sich beliebig tief verschachteln. Hier nur die Beschriftung der Ebenen (optional). Ebenen ohne Namen heißen „Ebene 5“, „Ebene 6“ usw.</p><form id="levelsf" class="f" style="max-width:640px">${Array.from({length:nIn},(_,i)=>`<label class="l">Ebene ${i+1}<input id="lv${i}" data-lv="${i}" value="${esc(levels[i]||'')}" ${i<1?'required':''} placeholder="${i>=levels.length?'optional':''}"></label>`).join('')}<div class="acts w" style="grid-column:1/-1"><button class="btn pri">Speichern</button></div></form>`;}
  }
  box.innerHTML=h;fillThumbs(box);
}
/* Einladen: E-Mail, Rolle und Standorte vorab festlegen; beim ersten Anmelden gilt das automatisch */
function inviteText(inv){return `Hallo${inv.name?' '+inv.name:''},\n\ndu bist zum Prüfbuch PSA eingeladen (Rolle: ${ROLE_T[inv.role]||inv.role}).\n\n1. Öffne ${APP_URL}\n2. Tippe auf „Registrieren“ und melde dich mit genau dieser E-Mail-Adresse an: ${inv.email}\n3. Bestätige die E-Mail, die du danach bekommst.\n\nDanach hast du sofort Zugang, ohne auf Freigabe zu warten.`}
function inviteBox(){
  if(!isAdm())return '';
  if(!invOk)return '<div class="note">Zentral einladen (E-Mail, Rolle, Standort): dafür einmal rollen-einladen.sql in Supabase ausführen.</div>';
  const own=lvl()>=4,roles=own?['editor','issuer','admin','reader','owner']:['editor','issuer','reader'];
  const sites=kids(null).filter(p=>!limited()||placeAllowed(p.id));
  const open=invites.filter(i=>!i.used_at);
  return `<details class="mgmt invbox" ${lastInvite||!team.length?'open':''}><summary>Person einladen</summary>
  <form id="invf" class="f" style="max-width:640px">
   <label class="l">E-Mail *<input id="inv-mail" type="email" autocomplete="off" required></label>
   <label class="l">Name<input id="inv-name" autocomplete="off"></label>
   <label class="l">Rolle<select id="inv-role">${roles.map(r=>`<option value="${r}">${ROLE_T[r]}</option>`).join('')}</select></label>
   <label class="l">Standort${limited()?' *':''}<select id="inv-site">${limited()&&sites.length>1?'<option value="">– Standort wählen –</option>':limited()?'':'<option value="">alle Standorte</option>'}${sites.map(p=>`<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select></label>
   ${slotOk()?`<label class="l">Platz (Modul A1–D30 oder ${esc(KOST)} K1–K10)<select id="inv-slot">${slotOptions(limited()&&sites.length===1?sites[0].id:'','')}</select></label>`:''}
   <div class="acts w" style="grid-column:1/-1"><button class="btn pri">Einladen</button></div></form>
  ${lastInvite?`<div class="note ok"><b>${esc(lastInvite.applied?lastInvite.email+' hatte sich schon registriert: Rolle und Standort gelten ab sofort.':'Einladung für '+lastInvite.email+' gespeichert.')}</b>${lastInvite.applied?'':`<br>Jetzt noch Bescheid geben: <a class="btn sm" href="mailto:${encodeURIComponent(lastInvite.email)}?subject=${encodeURIComponent('Einladung Prüfbuch PSA')}&body=${encodeURIComponent(inviteText(lastInvite))}">E-Mail schreiben</a> <button class="btn sm" data-copy="${esc(inviteText(lastInvite))}" data-copymsg="Einladungstext kopiert">Text kopieren</button>`}</div>`:''}
  ${open.length?`<h3 class="h3s">Offene Einladungen (${open.length})</h3>${open.map(i=>`<div class="row" style="grid-template-columns:minmax(0,1fr) auto auto"><span><b>${esc(i.name||i.email)}</b><span class="meta">${esc(i.name?i.email+' · ':'')}${esc(ROLE_T[i.role]||i.role)} · ${esc((i.places||[]).map(id=>placeById(id)?.name).filter(Boolean).join(', ')||'alle Standorte')}${i.slot&&placeById(i.slot)?' · Platz '+esc(placeById(i.slot).name):''}</span></span><button class="btn sm" data-copy="${esc(inviteText(i))}" data-copymsg="Einladungstext kopiert">Text</button><button class="btn sm danger" data-invdel="${esc(i.email)}">Zurückziehen</button></div>`).join('')}`:''}
  </details>`;
}
async function sendInvite(){
  const mail=$('#inv-mail').value.trim(),name=$('#inv-name').value.trim(),r=$('#inv-role').value,site=$('#inv-site')?.value||'',pl=site?[site]:[],slot=$('#inv-slot')?.value||null;
  if(!mail)return toast('Bitte die E-Mail-Adresse eingeben.');
  if(limited()&&!site)return toast('Bitte einen Standort wählen.');
  const {data,error}=await sb.rpc('pb_invite',slot?{mail,who:name,new_role:r,place_ids:pl,slot_id:slot}:{mail,who:name,new_role:r,place_ids:pl});
  if(error)return toast(/Standort|Zugang|Admins|E-Mail|einladen|Rolle/.test(error.message||'')?error.message:dbErr(error));
  lastInvite={email:mail.toLowerCase(),name,role:r,applied:data==='applied'};toast(data==='applied'?'Rolle und Standort gesetzt':'Einladung gespeichert');await loadAll();
}
function pwView(){openPanel(`<div class="ph"><h3>Passwort ändern</h3><button class="btn sm" data-act="close">Abbrechen</button></div><form class="pb" id="pwf"><p class="sub" style="margin-top:0">Angemeldet als ${esc(user?.email||'')}</p>
  <label class="l">Neues Passwort (mind. 8 Zeichen)<input id="pw1" type="password" autocomplete="new-password" minlength="8" required></label>
  <label class="l">Noch einmal<input id="pw2" type="password" autocomplete="new-password" minlength="8" required></label>
  <div class="acts" style="margin-top:14px"><button class="btn pri">Speichern</button></div></form>`);$('#pw1').focus()}
/* ---------- Produktkatalog: Marke, Typ und Bild einmal festlegen, beim Anlegen nur noch auswählen ---------- */
const catCount=id=>items.filter(i=>i.catalogId===id).length;
function catImg(c,cls){return c.image_url?symHtml(c.image_url,cls):`<span class="${cls} noimg">${esc((c.maker||c.name||'?').slice(0,1).toUpperCase())}</span>`}
function catCard(c){return `<div class="catcard w"><span class="catimgw">${catImg(c,'catimg')}</span><span><b>${esc(c.name)}</b><span class="meta">${esc([c.maker,c.model].filter(Boolean).join(' · ')||'–')} · ${esc(c.category||'Sonstiges')}</span><small class="hint">Aus dem Produktkatalog${isAdm()?` · <button type="button" class="linkbtn ed" data-catedit="${esc(c.id)}">im Katalog ändern</button>`:''}</small></span></div>`}
// Produktkatalog als Ordner je Kategorie (zugeklappt), darin die Kacheln mit Fotos
const catOpenG=new Set();
document.addEventListener('toggle',e=>{const k=e.target.dataset?.cg;if(k&&!e.target.dataset.auto){e.target.open?catOpenG.add(k):catOpenG.delete(k)}},true);
function catGrid(list,act){const m=new Map();for(const c of list){const k=(c.category||'').trim()||'Ohne Kategorie';if(!m.has(k))m.set(k,[]);m.get(k).push(c)}
  const keys=[...m.keys()].sort((a,b)=>catRank(a)-catRank(b)||a.localeCompare(b,'de'));
  return `<div class="catgroups">${keys.map(k=>{const id=act+'|'+low(k),L=m.get(k).sort((a,b)=>a.name.localeCompare(b.name,'de'));return `<details class="catgrp" data-cg="${esc(id)}" data-cat="${esc(k)}"${catOpenG.has(id)?' open':''}><summary><span class="oic">${FOLDER_SVG}</span><b>${esc(k)}</b><span class="meta">${L.length} Produkt${L.length===1?'':'e'}</span></summary>${catTiles(L,act)}</details>`}).join('')}</div>`}
function catTiles(list,act){return `<div class="catgrid">${list.map(c=>`<button type="button" class="catbtn" data-${act}="${esc(c.id)}">${catImg(c,'catimg')}<b>${esc(c.name)}</b><span class="meta">${esc([c.maker,c.model].filter(Boolean).join(' · '))}</span>${act==='catedit'?`<span class="meta">${catCount(c.id)} im Bestand</span>`:''}</button>`).join('')}</div>`}
function catAdmin(){
  if(!catOk)return '<div class="note">Der Produktkatalog ist noch nicht eingerichtet: bitte katalog-sets.sql in Supabase ausführen.</div>';
  return `<p class="sub">Hier legt ihr einmal fest, welche Produkte es gibt: Marke, Typ, Kategorie, Bild, Lebensdauer und Prüfintervall. Beim Anlegen wird dann nur noch das Produkt gewählt und Seriennummer, Produktionsdatum und NFC-Code eingetragen.</p>
  <div class="acts" style="margin:0 0 14px"><button class="btn pri" data-act="catnew">+ Produkt in den Katalog</button></div>
  ${catsEditor()}
  ${catalog.length?`<input type="search" id="catq2" placeholder="Katalog durchsuchen …" aria-label="Katalog durchsuchen" style="max-width:420px;margin-bottom:12px">`+catGrid(catalog,'catedit'):'<div class="empty">Der Katalog ist noch leer.</div>'}`;
}
// Kategorien bearbeiten (nur Gesamtadmin): Reihenfolge, umbenennen, löschen, hinzufügen
let catsOpen=false;
function catsEditor(){if(lvl()<4)return '';
  const nI=c=>items.filter(i=>!i.retired&&low(i.category)===low(c)).length,nC=c=>catalog.filter(x=>low(x.category||'')===low(c)).length;
  return `<details class="mgmt catsed" ${catsOpen?'open':''}><summary>Kategorien bearbeiten (${CATS.length})</summary>
  <p class="hint" style="margin:8px 0">Kategorien stehen überall alphabetisch. Beim Umbenennen bekommen alle Produkte und Katalogeinträge den neuen Namen.</p>
  ${CATS.map((c,k)=>`<div class="row catrow"><span><b>${esc(c)}</b><span class="meta"> · ${nI(c)} Produkte · ${nC(c)} im Katalog</span></span><span class="catbtns"><button type="button" class="btn sm" data-catren="${k}">Umbenennen</button><button type="button" class="btn sm" data-catdel="${k}">Löschen</button></span></div>`).join('')}
  <form class="inrow" id="catsadd" style="margin-top:10px"><input id="catsnew" placeholder="Neue Kategorie" aria-label="Neue Kategorie" autocomplete="off"><button class="btn pri sm">+ Kategorie</button></form>
  ${CATS.join('|')!==CATS0.join('|')?'<button type="button" class="btn sm" data-act="catsreset" style="margin-top:8px">Standardliste wiederherstellen</button>':''}</details>`}
async function saveCats(list){list=abc(list);const {error}=await sb.from(T_SET).upsert({key:'categories',value:list});if(error){toast(dbErr(error));return false}CATS=list;catsOpen=true;render();return true}
async function catsRename(k){const old=CATS[k],nu=(prompt('Neuer Name für „'+old+'“:',old)||'').trim();if(!nu||nu===old)return;
  if(CATS.some((c,i)=>i!==k&&low(c)===low(nu)))return toast('Diese Kategorie gibt es schon.');
  const list=CATS.slice();list[k]=nu;if(!await saveCats(list))return;
  const a=await sb.from('pb_catalog').update({category:nu}).eq('category',old),b=await sb.from(T_ITEMS).update({category:nu}).eq('category',old);
  if(a.error||b.error)toast(dbErr(a.error||b.error));else toast('Umbenannt in „'+nu+'“');
  catalog.forEach(c=>{if(c.category===old)c.category=nu});items.forEach(i=>{if(i.category===old)i.category=nu});if(low(catF)===low(old))catF=nu;render()}
async function catsDelete(k){const c=CATS[k],n=items.filter(i=>low(i.category)===low(c)).length+catalog.filter(x=>low(x.category||'')===low(c)).length;
  if(!confirm('Kategorie „'+c+'“ löschen?'+(n?'\n\n'+n+' Produkte/Katalogeinträge haben diese Kategorie noch. Sie behalten sie, bis du sie änderst.':'')))return;
  const list=CATS.slice();list.splice(k,1);if(await saveCats(list))toast('Kategorie gelöscht')}
document.addEventListener('click',e=>{const t=e.target.closest('[data-catmv],[data-catren],[data-catdel],[data-act="catsreset"]');if(!t)return;e.stopPropagation();
  if(t.dataset.catmv!==undefined){const k=+t.dataset.catmv,j=k+(+t.dataset.d),l=CATS.slice();if(j<0||j>=l.length)return;[l[k],l[j]]=[l[j],l[k]];saveCats(l)}
  else if(t.dataset.catren!==undefined)catsRename(+t.dataset.catren);
  else if(t.dataset.catdel!==undefined)catsDelete(+t.dataset.catdel);
  else if(confirm('Wieder die Standardliste mit '+CATS0.length+' Kategorien verwenden?'))saveCats(CATS0.slice())},true);
document.addEventListener('toggle',e=>{if(e.target.classList?.contains('catsed'))catsOpen=e.target.open},true);
document.addEventListener('submit',e=>{if(e.target.id!=='catsadd')return;e.preventDefault();e.stopImmediatePropagation();const inp=$('#catsnew'),n=(inp.value||'').trim();if(!n)return;
  if(CATS.some(c=>low(c)===low(n)))return toast('Diese Kategorie gibt es schon.');saveCats([...CATS,n]).then(ok=>{if(ok)toast('Kategorie „'+n+'“ hinzugefügt')})},true);
function catFilter(q,root){q=low(q.trim());
  root.querySelectorAll('.catgrp').forEach(g=>{const all=!!q&&low(g.dataset.cat||'').includes(q);let n=0;
    g.querySelectorAll('.catbtn').forEach(b=>{const hit=!q||all||low(b.textContent).includes(q);b.hidden=!hit;if(hit)n++});
    g.hidden=!!q&&!n;g.dataset.auto='1';g.open=q?n>0:catOpenG.has(g.dataset.cg);setTimeout(()=>delete g.dataset.auto,0)})}
function catForm(c){
  const x=c||{name:'',maker:'',model:'',category:'',image_url:'',life_years:10,life_from:'made',interval_months:12,manual_url:'',notes:''};
  const n=catCount(x.id);
  openPanel(`<div class="ph"><h3>${c?'Katalog: '+esc(c.name):'Neues Produkt im Katalog'}</h3><button class="btn sm" data-act="close">Abbrechen</button></div><form class="pb" id="catf" data-id="${esc(c?c.id:'')}">
  <div class="f"><label class="l">Marke / Hersteller<span class="sugw"><input id="f-maker" value="${esc(x.maker)}" data-sug="maker" autocomplete="off" placeholder="z. B. Petzl"></span></label>
  <label class="l">Bezeichnung / Type *<span class="sugw"><input id="f-name" value="${esc(x.name)}" data-sug="name" autocomplete="off" placeholder="z. B. Adjust"></span></label><input type="hidden" id="f-model" value="${esc(x.model)}">
  <label class="l w">Kategorie<select id="f-category">${catOptions(x.category)}</select><small class="hint">Für den Suchfilter: zeigt, wie viele Helme, Gurte, Bandschlingen … vorhanden sind.</small></label>
  <label class="l">Prüfintervall (Monate)<input id="f-interval" type="number" min="1" max="60" value="${esc(x.interval_months||12)}"></label>
  <label class="l">Lebensdauer (Jahre)<input id="f-life" value="${esc(lifeStr(x.life_years))}" placeholder="z. B. 10 oder unbegrenzt" autocomplete="off"></label>
  <label class="l">Lebensdauer zählt ab<select id="f-lfrom"><option value="made" ${x.life_from!=='use'?'selected':''}>Produktionsdatum</option><option value="use" ${x.life_from==='use'?'selected':''}>Erstnutzung (max. ${storeY} J. Lagerung)</option></select></label>
  <label class="l w">Gebrauchsanleitung / Herstellerseite (Link)<input id="f-manual" type="text" inputmode="url" autocapitalize="off" spellcheck="false" value="${esc(x.manual_url)}" placeholder="https://…" autocomplete="off"></label>
  ${symBlock({image:x.image_url})}
  <label class="l w">Notizen<textarea id="f-notes" rows="2">${esc(x.notes)}</textarea></label></div>
  <p id="ferr" style="color:var(--bad)" hidden></p>
  <div class="acts" style="margin-top:18px"><button class="btn pri">Speichern</button>${c?`<button type="button" class="btn danger" data-catdel="${esc(c.id)}">Aus dem Katalog löschen</button>`:''}</div>
  ${c&&n?`<p class="hint">${n} Produkt${n===1?'':'e'} im Bestand. Änderungen an Bezeichnung, Marke, Typ, Kategorie, Bild und Anleitung gelten auch für sie.</p>`:''}</form>`);
  fillThumbs($('#panel'));$('#f-maker').focus();
}
async function catSave(f){
  const g=k=>($('#f-'+k)?.value||'').trim(),err=t=>{const p=$('#ferr');p.hidden=false;p.textContent=t};
  if(!g('name'))return err('Bitte Bezeichnung / Type eingeben.');
  if(!g('category'))return err('Bitte eine Kategorie wählen.');
  const iv=parseInt(g('interval'),10)||12;if(iv<1||iv>60)return err('Prüfintervall: 1 bis 60 Monate.');
  const L=parseLife(g('life'));if(Number.isNaN(L))return err('Lebensdauer: Anzahl Jahre (1–50) oder „unbegrenzt“.');
  let mu=g('manual');if(mu&&!/^https?:\/\//i.test(mu))mu='https://'+mu;if(mu&&!safeUrl(mu))return err('Link ist ungültig.');
  const row={name:g('name'),maker:g('maker'),model:g('model'),category:g('category')||'Sonstiges',image_url:g('image'),life_years:L,life_from:$('#f-lfrom').value==='use'?'use':'made',interval_months:iv,manual_url:mu,notes:g('notes')};
  const id=f.dataset.id,dup=catalog.find(c=>c.id!==id&&low(c.name)===low(row.name)&&low(c.maker)===low(row.maker)&&low(c.model)===low(row.model));
  if(dup)return err('Dieses Produkt steht schon im Katalog.');
  const btn=f.querySelector('.btn.pri');btn.disabled=true;
  const nid=id||uuid(),{error}=id?await sb.from('pb_catalog').update(row).eq('id',id):await sb.from('pb_catalog').insert({id:nid,...row});
  btn.disabled=false;if(error)return err(dbErr(error));
  toast(id?'Katalog gespeichert':'„'+row.name+'“ steht jetzt im Katalog');closePanel();await loadAll();
  if(!id&&pickCtx&&catById(nid))startNew(catById(nid));
}
async function catDelete(id){
  const c=catById(id);if(!c)return;const n=catCount(id);
  if(!confirm('„'+c.name+'“ aus dem Katalog löschen?'+(n?' Die '+n+' Produkte im Bestand bleiben erhalten.':'')))return;
  const {error}=await sb.from('pb_catalog').delete().eq('id',id);if(error)return toast(dbErr(error));
  toast('Aus dem Katalog gelöscht');closePanel();await loadAll();
}
// Neues Produkt: erst aus dem Katalog wählen, dann Seriennummer usw. eintragen
function newItem(code,tid){
  if(!catOk)return tid?rcptNew(tid,code,null,null):editForm(null,code);
  pickCtx={code:code||'',tid:tid||null};const adm=isAdm()&&editMode;
  openPanel(`<div class="ph"><h3>Neues Produkt</h3><button class="btn sm" data-act="close">Abbrechen</button></div><div class="pb">
  <p class="sub" style="margin-top:0">Welches Produkt? Seriennummer, Produktionsdatum und NFC-Code kommen im nächsten Schritt.</p>
  ${catalog.length?`<input type="search" id="catq" placeholder="Suchen: Marke, Typ, Bezeichnung …" aria-label="Katalog durchsuchen" style="margin-bottom:12px;width:100%">`+catGrid(catalog,'catpick'):`<div class="empty">Der Produktkatalog ist noch leer.${isAdm()?(editMode?'':' Oben „✎ Bearbeiten“ einschalten, dann hier Produkte anlegen.'):' Ein Admin legt die Produkte unter Bearbeiten → Verwaltung → Produktkatalog an.'}</div>`}
  ${adm?`<div class="acts" style="margin-top:16px"><button class="btn" data-act="catnew" data-from="pick">+ Neues Produkt in den Katalog</button><button class="btn" data-act="freenew">Ohne Katalog anlegen</button></div>`:''}</div>`);
  fillThumbs($('#panel'));
}
function startNew(cat){const c=pickCtx||{code:'',tid:null};pickCtx=null;if(c.tid)rcptNew(c.tid,c.code,null,cat);else editForm(null,c.code,null,cat)}
/* ---------- Sets: Produkte, die zusammengehören (z. B. Adjust + Karabiner, Hüftgurt + Beinschlaufen) ---------- */
const setMembers=id=>items.filter(i=>i.setId===id);
const sameSpot=(a,b)=>(a.personId||'')===(b.personId||'')&&(a.personId||(a.placeId||'')===(b.placeId||''));
function setBox(it){
  if(!setOk)return '';
  const st=it.setId&&setById(it.setId),w=lvl()>=2&&canEditItem(it);
  if(!st)return w&&!it.retired?`<div class="acts" style="margin:12px 0 0"><button class="btn sm need2" data-setnew="${esc(it.id)}">🔗 Set bilden mit …</button></div>`:'';
  const ms=setMembers(st.id).filter(x=>x.id!==it.id);
  return `<div class="note setnote"><b>🔗 Set „${esc(st.name||'Set')}“</b> – gehört zusammen mit:
  ${ms.map(x=>`<button class="nm" data-open="${esc(x.id)}">${esc(x.name)}<span class="meta">${esc(sn(x))}${sameSpot(x,it)?'':' · <b class="warn">'+esc(whereText(x)||'ohne Ort')+'</b>'}</span></button>`).join('')||'<span class="meta">(sonst nichts)</span>'}
  ${w?`<span class="setacts"><button class="btn sm" data-setadd="${esc(st.id)}" data-anchor="${esc(it.id)}">+ Produkt dazu</button><button class="btn sm" data-setren="${esc(st.id)}">Umbenennen</button><button class="btn sm" data-setout="${esc(it.id)}">Aus dem Set lösen</button><button class="btn sm" data-setdel="${esc(st.id)}">Set auflösen</button></span>`:''}</div>`;
}
// Set bilden: ids = schon gewählte Produkte; anchor = Hauptartikel (z. B. Ski), dazu werden weitere gewählt oder gescannt
const setChk=(i,on,dis)=>`<label class="chk1 setc"><input type="checkbox" class="setchk" value="${esc(i.id)}"${on?' checked':''}${dis?' disabled':''}> <span class="nmimg">${symHtml(itImg(i),'ithumb')}<span>${esc(i.name)} <span class="meta">${esc(sn(i))}${i.setId&&setById(i.setId)?' · schon im Set „'+esc(setById(i.setId).name)+'“':''}</span></span></span></label>`;
const scanBtns=act=>`<div class="scanbtns"><button type="button" class="btn y sm" data-act="${act}">📷 Kamera</button>${'NDEFReader' in window?'<button type="button" class="btn ghost sm" data-act="nfc">NFC lesen</button>':''}</div>`;
function setForm(ids,anchor,setId){
  const st=setId&&setById(setId),a=anchor&&items.find(i=>i.id===anchor);
  const pre=new Set(ids||[]);if(a)pre.add(a.id);
  const cand=a?items.filter(i=>!i.retired&&!pre.has(i.id)&&sameSpot(i,a)&&!isBulk(i)&&(!st||i.setId!==st.id)).sort(catSort):[];
  const chosen=[...pre].map(id=>items.find(i=>i.id===id)).filter(Boolean);
  const def=st?st.name:[...new Set(chosen.map(i=>i.name))].join(' + ').slice(0,60);
  openPanel(`<div class="ph"><h3>${st?'Zum Set hinzufügen':'Set bilden'}</h3><button class="btn sm" ${a?`data-open="${esc(a.id)}"`:'data-act="close"'}>Abbrechen</button></div><form class="pb" id="setf" data-set="${esc(st?st.id:'')}" data-lead="${esc(a?a.id:chosen[0]?.id||'')}">
  <p class="sub" style="margin-top:0">Ein Set sind Produkte, die zusammengehören und gemeinsam ausgegeben und umgelagert werden. In den Listen steht nur der Hauptartikel${a?' („'+esc(a.name)+'“)':''}, die anderen stehen darin.</p>
  ${st?'':`<label class="l">Name des Sets<input id="setname" value="${esc(def)}" data-def="${esc(def)}" placeholder="z. B. Ski mit Bindung" autocomplete="off"></label>`}
  <div class="scanbox" style="margin:12px 0"><label for="setsc">Dazu scannen (QR-Code, NFC) oder Name / Seriennummer</label><div class="scanrow"><input id="setsc" autocomplete="off" placeholder="Code scannen oder tippen"><button type="button" class="btn y" data-act="setscgo">Dazu</button></div>${scanBtns('setcam')}</div>
  <p class="l" style="margin:14px 0 4px;font-weight:600">${st?'Neu dazu':'Im Set'}</p><div id="setchosen">${chosen.map(i=>setChk(i,true,a&&i.id===a.id)).join('')||'<p class="meta">Noch nichts gewählt.</p>'}</div>
  ${a?`<p class="l" style="margin:14px 0 4px;font-weight:600">Oder auswählen (am selben Ort: ${esc(whereText(a)||'ohne Ort')})</p>${cand.length?`<input type="search" id="setq" placeholder="Suchen …" aria-label="Suchen" style="margin-bottom:6px;width:100%"><div id="setcand">${catFold(cand,'set',l=>l.map(i=>setChk(i)).join(''))}</div>`:'<p class="meta">Hier liegt sonst nichts. Andere Produkte oben scannen oder per Name suchen.</p>'}`:''}
  <p id="ferr" style="color:var(--bad)" hidden></p>
  <div class="acts" style="margin-top:16px"><button class="btn pri">${st?'Hinzufügen':'Set bilden'}</button><button type="button" class="btn" data-act="mset">Viele Sets per Scan (Massenset)</button></div></form>`);
  fillThumbs($('#panel'));setTimeout(()=>$('#setsc')?.focus(),50);
}
// Code oder Name im Set-Formular: Produkt ankreuzen bzw. dazu nehmen
function setScan(code){
  const f=$('#setf');if(!f)return;code=String(code||'').trim();if(!code)return;
  let it=findCode(code);
  if(!it){const q=low(code),m=items.filter(i=>!i.retired&&!isBulk(i)&&(low(i.name).includes(q)||low(i.serial).includes(q)));if(m.length===1)it=m[0];else if(m.length>1){const sq=$('#setq');if(sq){sq.value=code;sq.dispatchEvent(new Event('input',{bubbles:true}))}return toast(m.length+' Treffer – bitte unten ankreuzen oder genauer suchen')}}
  if(!it)return toast('Nicht gefunden: '+code);
  if(isBulk(it))return toast('Mengenartikel können nicht in ein Set.');
  if(it.retired)return toast('„'+it.name+'“ ist ausgemustert.');
  const ex=f.querySelector(`.setchk[value="${CSS.escape(it.id)}"]`);
  if(ex){if(ex.checked&&ex.closest('#setchosen'))return toast('„'+it.name+'“ ist schon dabei');ex.checked=true;const d=ex.closest('details');if(d)d.open=true;$('#setchosen').append(ex.closest('label'))}
  else{const box=$('#setchosen');if(box.querySelector('p.meta'))box.innerHTML='';box.insertAdjacentHTML('beforeend',setChk(it,true));fillThumbs(box)}
  toast('✓ '+it.name+' '+sn(it)+' dazu');const i=$('#setsc');if(i){i.value='';i.focus()}
}
/* Massenset: zwei Produktarten festlegen (z. B. Hüftgurt + Beinschlaufen) und dann abwechselnd scannen – je zwei werden ein Set */
let mset={a:'',b:'',pend:null,done:[]};
function msetTypes(){const m=new Map();for(const i of items){if(i.retired||isBulk(i))continue;const k=i.name;if(!m.has(k))m.set(k,{name:k,cat:(i.category||'').trim()||'Sonstiges',n:0,free:0});const x=m.get(k);x.n++;if(!i.setId)x.free++}return [...m.values()]}
function msetOpts(cur){const ts=msetTypes(),cats=abc([...new Set(ts.map(t=>t.cat))]);
  return `<option value="">– Produkt wählen –</option>`+cats.map(c=>`<optgroup label="${esc(c)}">${ts.filter(t=>t.cat===c).sort((a,b)=>a.name.localeCompare(b.name,'de')).map(t=>`<option value="${esc(t.name)}"${t.name===cur?' selected':''}>${esc(t.name)} (${t.free} ohne Set)</option>`).join('')}</optgroup>`).join('')}
function msetForm(){
  const {a,b,pend,done}=mset,ready=a&&b&&a!==b;
  openPanel(`<div class="ph"><h3>Massenset bilden</h3><button class="btn sm" data-act="close">Fertig</button></div><div class="pb" id="mset">
  <p class="sub" style="margin-top:0">1. Die zwei Produkte festlegen, die zusammengehören. 2. Dann abwechselnd scannen: ${esc(a||'Produkt 1')}, ${esc(b||'Produkt 2')}, ${esc(a||'Produkt 1')}, ${esc(b||'Produkt 2')} … – je zwei werden sofort ein Set.</p>
  <label class="l">Hauptartikel (steht in den Listen)<select id="msa">${msetOpts(a)}</select></label>
  <label class="l">Gehört dazu<select id="msb">${msetOpts(b)}</select></label>
  ${a&&a===b?'<p class="hint" style="color:var(--bad)">Bitte zwei verschiedene Produkte wählen.</p>':''}
  ${ready?`<div class="scanbox" style="margin:12px 0"><label for="msc">${pend?`<b>Jetzt „${esc(pend.name===a?b:a)}“ scannen</b> (passend zu ${esc(pend.name)} ${esc(sn(pend))})`:'Scannen: QR-Code, NFC oder Seriennummer'}</label><div class="scanrow"><input id="msc" autocomplete="off" placeholder="Code scannen oder Seriennummer tippen"><button type="button" class="btn y" data-act="mscgo">OK</button></div>${scanBtns('mscam')}</div>`:''}
  ${done.length?`<h3 class="h3s">Gebildet (${done.length})</h3>${done.map((d,k)=>`<div class="row" style="grid-template-columns:minmax(0,1fr) auto"><span><b>${esc(d.an)}</b> ${esc(d.as)} + ${esc(d.bn)} ${esc(d.bs)}</span>${d.undone?'<span class="meta">rückgängig</span>':`<button class="btn sm" data-msundo="${k}">Rückgängig</button>`}</div>`).join('')}`:''}
  </div>`);
  setTimeout(()=>$('#msc')?.focus(),50);
}
async function msetScan(code){
  code=String(code||'').trim();if(!code||!$('#mset'))return;const {a,b}=mset;if(!a||!b||a===b)return;
  let it=findCode(code);if(!it){const m=items.filter(i=>!i.retired&&!isBulk(i)&&low(i.serial)===low(code));if(m.length===1)it=m[0]}
  const clr=()=>{const i=$('#msc');if(i){i.value='';i.focus()}};
  if(!it){clr();return toast('Nicht gefunden: '+code)}
  if(it.name!==a&&it.name!==b){clr();return toast('„'+it.name+'“ passt nicht – erwartet: '+a+' oder '+b)}
  if(it.setId&&setById(it.setId)){clr();return toast('„'+it.name+' '+sn(it)+'“ ist schon im Set „'+setById(it.setId).name+'“')}
  if(it.retired){clr();return toast('Ausgemustert')}
  const p=mset.pend;
  if(!p||p.name===it.name){if(p&&p.id!==it.id)toast('Wieder „'+it.name+'“ – nehme das neue ('+sn(it)+')');mset.pend=it;return msetForm()}
  const A=it.name===a?it:p,B=it.name===a?p:it;
  const sid=uuid(),row={id:sid,name:(a+' + '+b).slice(0,60),lead_id:A.id};
  let r=await sb.from('pb_sets').insert(row);if(r.error&&/lead_id/.test(r.error.message||'')){delete row.lead_id;r=await sb.from('pb_sets').insert(row)}
  if(r.error){clr();return toast(dbErr(r.error))}
  const u=await sb.from(T_ITEMS).update({set_id:sid}).in('id',[A.id,B.id]);if(u.error){await sb.from('pb_sets').delete().eq('id',sid);clr();return toast(dbErr(u.error))}
  sets.push(row);for(const x of [A,B]){x.setId=sid;const y=items.find(i=>i.id===x.id);if(y)y.setId=sid}mset.pend=null;mset.done.unshift({sid,an:A.name,as:sn(A),bn:B.name,bs:sn(B)});
  toast('🔗 Set: '+A.name+' '+sn(A)+' + '+B.name+' '+sn(B));msetForm();
}
async function msetUndo(k){const d=mset.done[k];if(!d||d.undone)return;
  const ms=setMembers(d.sid);if(ms.length){const {error}=await sb.from(T_ITEMS).update({set_id:null}).in('id',ms.map(i=>i.id));if(error)return toast(dbErr(error))}
  await sb.from('pb_sets').delete().eq('id',d.sid);ms.forEach(i=>i.setId=null);sets=sets.filter(x=>x.id!==d.sid);d.undone=true;toast('Rückgängig');msetForm()}
async function setSave(f){
  const err=t=>{const p=$('#ferr');p.hidden=false;p.textContent=t};
  const ids=[...f.querySelectorAll('.setchk')].filter(x=>x.checked).map(x=>x.value);
  let sid=f.dataset.set;
  if(!sid&&ids.length<2)return err('Bitte mindestens zwei Produkte wählen.');
  if(sid&&!ids.some(id=>items.find(i=>i.id===id)?.setId!==sid))return err('Bitte ein Produkt zum Hinzufügen wählen.');
  if(ids.some(id=>isBulk(items.find(i=>i.id===id))))return err('Mengenartikel können nicht in ein Set. Erst einzeln erfassen.');
  const btn=f.querySelector('.btn.pri');btn.disabled=true;
  const old=new Set(ids.map(id=>items.find(i=>i.id===id)?.setId).filter(x=>x&&x!==sid));
  if(!sid){sid=uuid();const ni=$('#setname'),auto=!ni||ni.value.trim()===ni.dataset.def,
    name=(auto?[...new Set([f.dataset.lead,...ids.filter(x=>x!==f.dataset.lead)].map(id=>items.find(i=>i.id===id)?.name).filter(Boolean))].join(' + ').slice(0,60):ni.value.trim())||'Set',row={id:sid,name},ld=f.dataset.lead;if(ld&&ids.includes(ld))row.lead_id=ld;
    let r=await sb.from('pb_sets').insert(row);if(r.error&&/lead_id/.test(r.error.message||'')){delete row.lead_id;r=await sb.from('pb_sets').insert(row)}
    if(r.error){btn.disabled=false;return err(dbErr(r.error))}}
  const {error}=await sb.from(T_ITEMS).update({set_id:sid}).in('id',ids);
  if(error){btn.disabled=false;return err(dbErr(error))}
  items.forEach(i=>{if(ids.includes(i.id))i.setId=sid});for(const o of old)await setTidy(o);
  sel.clear();toast('Set gespeichert: '+ids.length+' Produkte');await loadAll();showItem(ids[0]);
}
// Set mit weniger als 2 Produkten auflösen
async function setTidy(id){const ms=setMembers(id);if(ms.length>=2)return;
  if(ms.length)await sb.from(T_ITEMS).update({set_id:null}).in('id',ms.map(i=>i.id));await sb.from('pb_sets').delete().eq('id',id)}
async function setOut(itemId){const it=items.find(i=>i.id===itemId);if(!it?.setId)return;const sid=it.setId;
  const {error}=await sb.from(T_ITEMS).update({set_id:null}).eq('id',itemId);if(error)return toast(dbErr(error));
  it.setId=null;await setTidy(sid);toast('Aus dem Set gelöst');await loadAll();showItem(itemId)}
async function setDissolve(sid){const st=setById(sid);if(!st||!confirm('Set „'+(st.name||'Set')+'“ auflösen? Die Produkte bleiben, gehören dann nur nicht mehr zusammen.'))return;
  const ms=setMembers(sid);if(ms.length){const {error}=await sb.from(T_ITEMS).update({set_id:null}).in('id',ms.map(i=>i.id));if(error)return toast(dbErr(error))}
  await sb.from('pb_sets').delete().eq('id',sid);toast('Set aufgelöst');const o=openId;await loadAll();if(o)showItem(o)}
async function setRename(sid){const st=setById(sid);if(!st)return;const n=prompt('Neuer Name für das Set:',st.name||'');if(n===null||!n.trim())return;
  const {error}=await sb.from('pb_sets').update({name:n.trim()}).eq('id',sid);if(error)return toast(dbErr(error));st.name=n.trim();toast('Umbenannt');if(openId)showItem(openId)}
// Ids um die übrigen Produkte ihrer Sets ergänzen
function withSets(ids){const out=[...ids];for(const id of ids){const it=items.find(i=>i.id===id);if(it?.setId)setMembers(it.setId).forEach(m=>{if(!m.retired&&!out.includes(m.id))out.push(m.id)})}return out}
// Zeile im Team: Name und E-Mail oben über die ganze Breite, darunter Rechte, Standort und Platz
const slotOk=()=>team.some(r=>'slot' in r);
function siteOfUser(uid){const mine=userPlaces.filter(u=>u.user_id===uid&&placeById(u.place_id));if(!mine.length)return '';if(mine.length===1&&!placeById(mine[0].place_id).parent_id)return mine[0].place_id;return '__multi'}
let teamQ='';const teamShut=new Set();
document.addEventListener('toggle',e=>{const k=e.target.dataset?.tgrp;if(k){e.target.open?teamShut.delete(k):teamShut.add(k)}},true);
document.addEventListener('input',e=>{if(e.target.id==='teamq'){teamQ=e.target.value;const pos=e.target.selectionStart;renderAdmin();const q=$('#teamq');if(q){q.focus();try{q.setSelectionRange(pos,pos)}catch(x){}}}});
function teamRow(r,own){
  const mine=userPlaces.filter(u=>u.user_id===r.user_id&&placeById(u.place_id)),site=siteOfUser(r.user_id);
  const slotSite=r.slot&&placeById(r.slot)?chainOf(r.slot)[0].id:'',siteForSlot=site&&site!=='__multi'?site:slotSite;
  const nmParts=(r.name||'').trim().split(/\s+/).filter(Boolean),dispName=nmParts.length>1?nmParts[nmParts.length-1]+' '+nmParts.slice(0,-1).join(' '):(r.name||r.email);
  const head=`<div class="tmhead"><b>${esc(dispName)}</b><span class="meta">${esc(r.name?r.email:'')}${r.user_id===user.id?(r.name?' · ':'')+'du':''}</span></div>`;
  if(!own)return `<div class="row teamrow${r.role==='pending'?' pend':''}">${head}<div class="tmctl"><span class="pill">${esc(ROLE_T[r.role]||r.role)}</span>${mine.length?`<span class="meta">Standort: ${esc(mine.map(u=>pathText(u.place_id)).join(', '))}</span>`:''}${r.slot&&placeById(r.slot)?`<span class="meta">Platz: ${esc(slotName(r.slot))}</span>`:''}</div></div>`;
  const roleSel=`<label class="tml">Rechte<select data-setrole="${esc(r.user_id)}">${Object.keys(ROLE_T).filter(k=>k!=='none').map(k=>`<option value="${k}"${k===r.role?' selected':''}>${ROLE_T[k]}</option>`).join('')}</select></label>`;
  const siteSel=!upOk?'':r.role==='owner'?`<label class="tml">Standort<span class="tmfix">alle</span></label>`:`<label class="tml">Standort<select data-upsite="${esc(r.user_id)}"><option value="">alle</option>${kids(null).map(p=>`<option value="${esc(p.id)}"${p.id===site?' selected':''}>${esc(p.name)}</option>`).join('')}${site==='__multi'?`<option value="__multi" selected>mehrere: ${esc(mine.map(u=>placeById(u.place_id).name).join(', '))}</option>`:''}</select></label>`;
  const slotSel=slotOk()?`<label class="tml">Platz<select data-setslot="${esc(r.user_id)}">${slotOptions(siteForSlot,r.slot)}</select></label>`:'';
  return `<div class="row teamrow${r.role==='pending'?' pend':''}">${head}<div class="tmctl">${roleSel}${siteSel}${slotSel}</div>${mine.length&&r.role!=='owner'?`<div class="tmvis">${visSel(r.user_id)}</div>`:''}</div>`}
function upBox(r,own){
  if(!upOk)return '';
  const mine=userPlaces.filter(u=>u.user_id===r.user_id&&placeById(u.place_id));
  if(r.role==='owner')return '<span class="upl"><span class="meta">Standorte: alle</span></span>';
  if(!own)return mine.length?`<span class="upl"><span class="meta">Standorte: ${esc(mine.map(u=>pathText(u.place_id)).join(', '))}</span></span>`:'';
  const ex=new Set(mine.map(u=>u.place_id));
  return `<span class="upl"><span class="meta">Standorte:</span>${mine.length?mine.map(u=>`<span class="upchip">${esc(pathText(u.place_id))}<button class="linkbtn" data-uprm="${esc(r.user_id)}" data-pl="${esc(u.place_id)}" aria-label="Standort entfernen">×</button></span>`).join(''):'<span class="meta"><b>alle</b></span>'}
  <select data-upadd="${esc(r.user_id)}" aria-label="Standort hinzufügen"><option value="">+ nur Standort …</option>${placeOptions('',ex,true)}</select>${mine.length?visSel(r.user_id):''}</span>`;
}
function visSel(uid){
  const v=hideSet.u[uid]||'';
  return `<label class="upvis"><span class="meta">Andere Standorte:</span><select data-upvis="${esc(uid)}" aria-label="Andere Standorte sehen"><option value=""${v===''?' selected':''}>Standard (${hideSet.hide?'ausgeblendet':'ansehen'})</option><option value="all"${v==='all'?' selected':''}>ansehen</option><option value="own"${v==='own'?' selected':''}>ausblenden</option></select></label>`;
}
function showPlace(id){
  const p=placeById(id);if(!p)return toast('Diesen Ort gibt es nicht (mehr).');
  openId=null;const ch=chainOf(id),d=ch.length,its=itemsAt(id),ks=kids(id),adm=lvl()>=3,here=items.filter(i=>!i.personId&&i.placeId===id);
  const st=subtree(id);
  const fk=fixedKind(id),lvName=fk?{site:'Standort',top2:'Bereich',modnum:'Modul',kost:'Kost',person:'Person'}[fk]:levelName(d-1);
  openPanel(`<div class="ph" style="box-shadow:inset 6px 0 0 ${placeColor(id)}"><h3>${esc(p.name)}</h3><button class="btn sm" data-act="close">Schließen</button></div><div class="pb">
  <p class="crumbs">${ch.map((c,i)=>i<d-1?`<button class="nm" data-place="${esc(c.id)}">${esc(c.name)}</button> › `:`<b>${esc(c.name)}</b>`).join('')}<span class="meta"> · ${esc(lvName)}</span></p>
  ${ks.length?(ks.every(k=>fixedKind(k.id)==='person')?`<h3 class="h3s" style="margin-top:4px">Personen</h3><div class="pgrid">${ks.map(k=>{const n=itemsAt(k.id).length;return `<button class="pcell${n?' has':''}" data-place="${esc(k.id)}"><b>${esc(k.name)}</b><span>${n||'–'}</span></button>`}).join('')}</div>`:`<h3 class="h3s" style="margin-top:4px">${esc(kidsLabel(id,d))}</h3>${ks.map(k=>{const n=itemsAt(k.id).length;return `<div class="row crow" style="grid-template-columns:minmax(0,1fr) auto;--c:${placeColor(k.id)}"><button class="nm" data-place="${esc(k.id)}">${esc(k.name)}${awayBadge(k.id)}</button><span class="cnt">${n}</span></div>`}).join('')}`):''}
  ${putPlaceBox(id)}
  ${(()=>{const aw=its.filter(i=>i.transferId&&!i.retired);return aw.length?`<div class="awnote"><b>Gerade nicht da: ${aw.length} Produkt${aw.length===1?'':'e'}</b>${aw.map(i=>`<button class="nm" data-open="${esc(i.id)}">${esc(i.name)}<span class="meta">${esc(lentText(i))}${i.placeId!==id?' · aus '+esc(pathText(i.placeId).split(' › ').slice(d).join(' › ')):''}</span></button>`).join('')}</div>`:''})()}
  ${(()=>{const ow=fk==='person'?personOfFolder(id):null;if(fk==='person')return ow?`<p class="owner">Persönlich zugewiesen an <button class="linkbtn" data-person="${esc(ow.id)}"><b>${esc(ow.name)}</b></button></p>`:'';
    const pp=people.filter(x=>x.place_id===id).sort((a,b)=>a.name.localeCompare(b.name,'de'));return pp.length?`<details class="pplist"${pp.length<=6?' open':''}><summary><h3 class="h3s" style="display:inline">Personen hier (${pp.length})</h3></summary>${pp.map(x=>{const xi=personItems(x.id),bad=xi.filter(i=>['over','lock','exp','new'].includes(status(i).k)).length;return `<div class="row" style="grid-template-columns:minmax(0,1fr) auto"><button class="nm" data-person="${esc(x.id)}">${esc(x.name)}<span class="meta">${xi.length} Produkt${xi.length===1?'':'e'}</span></button>${bad?`<span class="pill p-over">${bad} offen</span>`:xi.length?'<span class="pill p-ok">alles ok</span>':''}</div>`}).join('')}</details>`:''})()}
  ${here.length||!ks.length?`<div class="h3row"><h3 class="h3s">Produkte hier</h3>${(()=>{const g=here.filter(groupable),nn=g.filter(i=>status(i).k==='new').length;return g.length>1?`<button class="btn sm pri need2" data-ginsp="${esc(id)}">${nn>1?'Erstprüfung für alle ('+nn+')':'Alle prüfen ('+g.length+')'}</button>`:''})()}</div>
  ${here.length?panelRows(here,i=>`<div class="row srow s-${grp(status(i).k)}" style="grid-template-columns:minmax(0,1fr) auto"><button class="nm nmimg" data-open="${esc(i.id)}">${symHtml(itImg(i),'ithumb')}<span>${esc(i.name)}<span class="meta">${esc(sn(i))}${setBadge(i)}</span>${i.transferId?`<span class="awline ${isTransit(i)?'aw-t':'aw-l'}">${esc(lentText(i))}${loanOf(i)?.due&&isLent(i)?' · zurück bis '+fmt(loanOf(i).due):''}</span>`:''}</span></button>${pill(status(i))}</div>`,'p:'+id):'<div class="empty">Hier ist noch nichts.</div>'}`:''}
  <div class="acts allmore" style="margin-top:22px"><button class="btn" data-act="printplace" data-id="${esc(id)}">QR-Etikett drucken</button>${ks.length?`<button class="btn" data-act="printplacetree" data-id="${esc(id)}">Etiketten mit Unterorten</button>`:''}<button class="btn" data-act="invhere" data-id="${esc(id)}">Inventur hier</button>${adm?`<button class="btn" data-act="movehere" data-id="${esc(id)}">Produkte hierher umlagern</button>`:''}<button class="btn" data-act="listplace" data-id="${esc(id)}">Im Inventar zeigen</button><button class="btn" data-act="reportplace" data-id="${esc(id)}">Bestandsliste drucken</button>${adm&&placeAllowed(id)&&its.some(i=>!i.retired&&!i.transferId)?`<button class="btn" data-act="placeout" data-id="${esc(id)}">Alle Produkte an anderen Standort ausgeben</button>`:''}</div>
  <div class="tag" style="margin-top:14px"><div class="qr">${qrSvg(placeLink(id))}</div><div><b>${esc(levelName(d-1))}</b><code>${esc(pathText(id))}</code><p style="margin:8px 0 0">${its.length} Produkt${its.length===1?'':'e'}${ks.length?' · '+ks.length+' Unterorte':''}</p></div></div>
  ${adm&&placeAllowed(id)?`<section class="edzone ed"><h3 class="h3s">Ordner bearbeiten</h3>${fixedKind(id)?`<p class="hint">Fester Ordner der Standort-Struktur: Name und Lage sind nicht änderbar.${lockKids(id)?' Eigene Unterordner sind hier nicht möglich.':''}</p>`:''}${lockKids(id)&&ks.some(k=>!fixedKind(k.id))?`<p class="hint">Nicht Teil der festen Struktur (bei Bedarf öffnen, leeren und löschen): ${ks.filter(k=>!fixedKind(k.id)).map(k=>`<button class="linkbtn" data-place="${esc(k.id)}">${esc(k.name)}</button>`).join(', ')}</p>`:''}${!p.parent_id&&structMissing(p)?`<button class="btn pri" data-act="buildstruct" data-id="${esc(id)}" style="margin-bottom:10px">Ordnerstruktur vervollständigen</button>`:''}${adm&&d<maxDepth()&&placeAllowed(id)&&!lockKids(id)?`<form class="inrow ed addrow" id="addchild" data-parent="${esc(id)}"><input id="addchildname" placeholder="Neu: ${esc(levelName(d))}, z. B. Regal 1, Regal 2" aria-label="Name"><button class="btn sm pri">Anlegen</button></form><p class="hint addhint">Mehrere auf einmal: mit Komma trennen (Regal A, Regal B, Kühlraum) oder als Bereich (Fach 1-10 legt Fach 1 bis Fach 10 an).</p>`:''}`:''}
  ${adm&&placeAllowed(id)?`<div class="acts placeed ed" style="margin:14px 0 0">${!p.parent_id&&!modCount(p)&&siteTpl.some(n=>!ks.some(k=>low(k.name)===low(n)))?`<button class="btn" data-act="addtpl" data-id="${esc(id)}">Standard-Ordner ergänzen</button>`:''}${d<maxDepth()&&!lockKids(id)?`<button class="btn pri" data-act="addsub" data-id="${esc(id)}">+ Unterordner in „${esc(p.name)}“</button>`:''}${fixedKind(id)?'':`<button class="btn" data-act="renplace" data-id="${esc(id)}">Umbenennen</button><button class="btn" data-act="mvopen" data-id="${esc(id)}">Verschieben in …</button>${canDupPlace(id)?`<button class="btn" data-act="dupplace" data-id="${esc(id)}">Duplizieren</button>`:''}${ks.length?`<button class="btn" data-act="subsite" data-id="${esc(id)}">Außenstelle mit gleichen Ordnern</button>`:''}${ks.length||its.some(i=>i.placeId===id)?`<button class="btn" data-act="midplace" data-id="${esc(id)}">Ebene dazwischen einfügen</button>`:''}${canDelPlace(id)?`<button class="btn danger" data-act="delplace" data-id="${esc(id)}">Löschen</button>`:''}`}</div>`:''}
  <div class="ed">${colorBox(id)}</div>
  ${adm&&placeAllowed(id)&&!fixedKind(id)?`<details class="mgmt ed"><summary>Ort bearbeiten</summary>
    <form class="inrow" id="renplace" data-id="${esc(id)}"><input id="renplacename" value="${esc(p.name)}" aria-label="Neuer Name"><button class="btn sm pri">Umbenennen</button></form>
    <label class="l">Verschieben unter<span class="inrow">${placePick('mvplace',p.parent_id||'',{empty:'– oberste Ebene ('+levelName(0)+') –',exclude:st})}<button class="btn sm" data-act="mvplace" data-id="${esc(id)}">Verschieben</button></span></label>
    <label class="l">Zusammenführen mit (Produkte und Unterorte wandern dorthin, dieser Ort wird gelöscht)<span class="inrow">${placePick('mgplace','',{empty:'– Ziel wählen –',exclude:st})}<button class="btn sm" data-act="mgplace" data-id="${esc(id)}">Zusammenführen</button></span></label>
    ${canDelPlace(id)?`<button class="btn danger sm" data-act="delplace" data-id="${esc(id)}">Ort löschen …</button>`:''}
  </details>`:''}
  ${adm&&placeAllowed(id)?'</section>':''}
  </div>`);
}
// Früher persönlich zugewiesene Produkte in den Ordner der Person übernehmen (z. B. K10)
async function person2place(pid,btn){const p=personById(pid);if(!p||!p.place_id)return;const ids=itemsOf(pid).filter(i=>!i.transferId&&!i.retired).map(i=>i.id);if(!ids.length)return toast('Nichts zu übernehmen.');
  if(!confirm(ids.length+' Produkt'+(ids.length===1?'':'e')+' nach „'+pathText(p.place_id)+'“ übernehmen?'))return;
  btn.disabled=true;const args={ids,target:p.place_id,note:'aus persönlicher Zuweisung'};if(staffOk)args.confirm=false;
  const {error}=await sb.rpc('pb_issue',args);if(error){btn.disabled=false;return toast(xErr(error))}
  toast('Übernommen: '+ids.length+' Produkt'+(ids.length===1?'':'e'));await loadAll();showPlace(p.place_id)}
function showPerson(id){
  const p=personById(id);if(!p)return;openId=null;const its=personItems(id),adm=lvl()>=3,old=itemsOf(id);
  openPanel(`<div class="ph"><h3>${esc(p.name)}</h3><button class="btn sm" data-act="close">Schließen</button></div><div class="pb">
  <p class="sub" style="margin:0 0 10px">${p.place_id&&placeById(p.place_id)?`<button class="linkbtn" data-place="${esc(p.place_id)}">${esc(pathText(p.place_id))}</button> · `:''}Persönlich zugewiesen · ${its.length} Produkt${its.length===1?'':'e'}</p>${old.length&&personFolder(p)?`<p class="hint" style="margin:0 0 10px">${old.length===1?'1 Produkt ist':old.length+' Produkte sind'} noch auf die alte Art zugewiesen. „Alle nach ${esc(placeById(p.place_id).name)} übernehmen“ legt sie in den Ordner der Person.</p>`:''}${adm?`<div class="acts" style="margin:0 0 12px"><button class="btn pri" data-act="assignto" data-id="${esc(id)}">Persönlich zuweisen …</button></div>`:''}
  ${adm?`<label class="l" style="margin:0 0 14px">Standort der Person${personPlaceSel('pplace',p.place_id,'data-pid="'+esc(id)+'"')}</label>`:''}
  <div class="acts">${its.filter(groupable).length>1?`<button class="btn pri need2" data-ginsp="person:${esc(id)}">Alle prüfen (${its.filter(groupable).length})</button>`:''}<button class="btn${its.filter(groupable).length>1?'':' pri'}" data-act="handover" data-id="${esc(id)}" ${its.length?'':'disabled'}>Ausgabeprotokoll drucken</button>${adm&&old.length&&personFolder(p)&&placeAllowed(p.place_id)?`<button class="btn" data-act="person2place" data-id="${esc(id)}">Alle nach „${esc(placeById(p.place_id).name)}“ übernehmen</button>`:''}<button class="btn" data-act="listperson" data-id="${esc(id)}">Im Inventar zeigen</button></div>
  ${its.length?panelRows(its,i=>`<div class="row srow s-${grp(status(i).k)}" style="grid-template-columns:minmax(0,1fr) auto"><button class="nm nmimg" data-open="${esc(i.id)}">${symHtml(itImg(i),'ithumb')}<span>${esc(i.name)}<span class="meta">${esc(sn(i))}${setBadge(i)}</span></span></button>${pill(status(i))}</div>`,'pe:'+id):'<div class="empty">Keine Ausrüstung zugewiesen.</div>'}
  ${adm?`<details class="mgmt"><summary>Person bearbeiten</summary>
    <form class="inrow" id="renperson" data-id="${esc(id)}"><input id="renpersonname" value="${esc(p.name)}" aria-label="Neuer Name"><button class="btn sm pri">Umbenennen</button></form>
    <label class="l">Zusammenführen mit (bei doppelt angelegten Namen)<span class="inrow"><select id="mgperson"><option value="">– Ziel wählen –</option>${people.filter(x=>x.id!==id).sort((a,b)=>a.name.localeCompare(b.name,'de')).map(x=>`<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select><button class="btn sm" data-act="mgperson" data-id="${esc(id)}">Zusammenführen</button></span></label>
    <button class="btn danger sm" data-act="delperson" data-id="${esc(id)}" ${its.length?'disabled':''}>Person löschen</button>${its.length?'<small class="hint"> Erst alle Produkte umlagern.</small>':''}
  </details>`:''}</div>`);
}
async function placeAction(act,id){
  const p=placeById(id);if(!p)return;
  if(fixedKind(id)&&['mvplace','mgplace','delplace','delplacego','renplace','dupplace','dupplacego','midplace','midplacego','subsite','mvopen'].includes(act))return toast('Fester Ordner der Standort-Struktur – nicht änderbar.');
  if(lockKids(id)&&['addsub','addtpl'].includes(act))return toast('In diesem festen Ordner sind keine eigenen Unterordner möglich.');
  if(act==='buildstruct'){try{const n=await buildStructure(id);toast(n?n+' Ordner angelegt':'Struktur ist vollständig.')}catch(e){toast(dbErr(e));await loadAll()}render();return showPlace(id)}
  if(act==='mvplace'){const to=$('#mvplace').value||null;
    const {error}=await sb.from(T_PL).update({parent_id:to}).eq('id',id);
    if(error)return toast(/Ebenen|selbst/.test(error.message||'')?error.message:/duplicate|23505/.test((error.code||'')+(error.message||''))?'Am Ziel gibt es schon einen Ort mit diesem Namen.':dbErr(error));
    p.parent_id=to;toast('Verschoben');showPlace(id);render();}
  else if(act==='mgplace'){const to=$('#mgplace').value;if(!to)return toast('Bitte ein Ziel wählen.');
    let r=await sb.from(T_ITEMS).update({place_id:to}).eq('place_id',id);if(r.error)return toast(dbErr(r.error));
    r=await sb.from(T_PL).update({parent_id:to}).eq('parent_id',id);if(r.error){await loadAll();return toast(/Ebenen/.test(r.error.message||'')?r.error.message:'Unterorte konnten nicht verschoben werden (gleicher Name am Ziel?).')}
    r=await sb.from(T_PL).delete().eq('id',id);if(r.error){await loadAll();return toast(dbErr(r.error))}
    toast('Zusammengeführt mit „'+pathText(to)+'“');await loadAll();showPlace(to);}
  else if(act==='delplace')delPlaceView(id);
  else if(act==='delplacego')delPlaceGo(id);
  else if(act==='addsub'){const n=prompt('Neuer Unterordner in „'+p.name+'“\n(mehrere mit Komma trennen, z. B. Turm, Lager – oder Fach 1-10):','');if(n&&n.trim()&&await createPlaces(n,id)){treeOpen.add(id);saveOpen();render();showPlace(id)}}
  else if(act==='mvopen'){const m=document.querySelector('#panel details.mgmt');if(m){m.open=true;const s=document.querySelector('[data-ppk="mvplace"]');s.scrollIntoView({behavior:'smooth',block:'center'});setTimeout(()=>s.focus(),300)}}
  else if(act==='dupplace')dupPlaceView(id);
  else if(act==='subsite')dupPlaceView(id,'in');
  else if(act==='addtpl'){const r=await addTplFolders(id);if(r>0)toast(r+' Standard-Ordner ergänzt');render();showPlace(id)}
  else if(act==='midplace')midPlaceView(id);
  else if(act==='midplacego')midPlaceGo(id);
  else if(act==='dupplacego')dupPlaceGo(id);
  else if(act==='renplace'){const n=prompt('Neuer Name für „'+p.name+'“:',p.name);if(n!==null)renamePlace(id,n)}
}
// Ordner duplizieren: mit allen Unterordnern, Produkte auf Wunsch als neue Produkte (ohne Seriennummer, neues Etikett)
function canDupPlace(id){const p=placeById(id);return !!p&&lvl()>=3&&(p.parent_id?placeAllowed(p.parent_id):!limited())}
function nameSeq(first,n){const m=String(first).match(/^(.*?)(\d+)(\D*)$/);
  if(m){const w=m[2].startsWith('0')?m[2].length:0;return Array.from({length:n},(_,i)=>m[1]+(w?String(+m[2]+i).padStart(w,'0'):(+m[2]+i))+m[3])}
  return Array.from({length:n},(_,i)=>i?first+' '+(i+1):first)}
function nextFree(p){const sib=new Set(kids(p.parent_id).map(x=>low(x.name)));const m=p.name.match(/^(.*?)(\d+)(\D*)$/);
  for(let k=1;k<500;k++){const c=m?nameSeq(p.name,k+1)[k]:p.name+' '+(k+1);if(!sib.has(low(c)))return c}return p.name+' (Kopie)'}
const copyable=(id)=>{const S=subtree(id);return items.filter(i=>i.placeId&&S.has(i.placeId)&&!i.retired&&!i.transferId&&!i.personId)};
function freeIn(pid,base){const sib=new Set(kids(pid).map(x=>low(x.name)));if(!sib.has(low(base)))return base;for(let k=2;k<500;k++)if(!sib.has(low(base+' '+k)))return base+' '+k;return base+' (neu)'}
function dupPlaceView(id,mode){
  const p=placeById(id);if(!p)return;const inside=mode==='in',sub=subtree(id).size-1,its=copyable(id),pcs=its.length,ks=kids(id).length;
  openPanel(`<div class="ph"><h3>${inside?`Außenstelle in „${esc(p.name)}“`:`„${esc(p.name)}“ duplizieren`}</h3><button class="btn sm" data-place="${esc(id)}">Abbrechen</button></div><div class="pb">
  <p class="crumbs">${esc(pathText(id))}</p>
  ${inside?`<p>Es entsteht ein neuer Ordner <b>in</b> „${esc(p.name)}“ (z. B. eine Außenstelle), der dieselben ${ks===1?'<b>Unterordner</b>':`<b>${sub} Unterordner</b>`} bekommt wie „${esc(p.name)}“. „${esc(p.name)}“ selbst behält alle seine Ordner.</p>
  <p class="hint" style="margin:-6px 0 12px">Beispiel: Linz › Turm, Lager … und neu Linz › Außenstelle Urfahr › Turm, Lager …</p>`
  :`<p>Es entsteht ein gleicher Ordner daneben${sub===1?' mit seinem <b>Unterordner</b>':sub?` mit allen <b>${sub} Unterordnern</b>`:''}.</p>`}
  <form class="f" id="dupf" data-id="${esc(id)}" data-mode="${inside?'in':''}" onsubmit="return false">
    <label class="l">${inside?'Name der Außenstelle':'Name der Kopie'}<input id="dupname" value="${esc(inside?freeIn(id,'Außenstelle'):nextFree(p))}" required></label>
    <label class="l">${inside?'Wie viele Außenstellen?':'Wie viele Kopien?'}<input id="dupn" type="number" min="1" max="20" value="1" inputmode="numeric"></label>
    <p class="hint w" id="dupprev"></p>
    ${its.length?`<label class="chk1 w"><input type="checkbox" id="dupitems"> Inhalt mitkopieren (${pcs} Produkt${pcs===1?'':'e'}${its.some(isBulk)?', Mengenartikel mit gleicher Stückzahl':''})</label>
    <div class="duplist w" id="duplist" hidden><div class="dupbar"><span id="dupcnt"></span><button type="button" class="linkbtn" data-dupall="1">alle</button><button type="button" class="linkbtn" data-dupall="0">keine</button></div>
    ${[...new Set(its.map(i=>i.placeId))].sort((a,b)=>pathText(a).localeCompare(pathText(b),'de')).map(pid=>`<div class="dupgrp"><b>${esc(pid===id?p.name:pathText(pid).split(' › ').slice(chainOf(id).length-1).join(' › '))}</b>${its.filter(i=>i.placeId===pid).sort((a,b)=>a.name.localeCompare(b.name,'de')).map(i=>`<label class="duprow"><input type="checkbox" class="dupchk" value="${esc(i.id)}" checked><span>${esc(i.name)}<small>${esc(sn(i)||i.tag||'')}${i.maker?' · '+esc(i.maker):''}</small></span></label>`).join('')}</div>`).join('')}</div>
    <p class="hint w">Kopierte Produkte werden als <b>neue Produkte</b> angelegt: gleiche Bezeichnung, Hersteller, Modell, Kategorie, Prüfintervall und Bild. Seriennummer bleibt leer, der Etikett-Code wird neu vergeben (QR-Etiketten kannst du danach drucken). Prüfungen werden nicht übernommen – die Produkte stehen auf „Erstprüfung offen“.</p>`:''}
  </form>
  <div class="acts" style="margin-top:18px"><button class="btn pri" data-act="dupplacego" data-id="${esc(id)}">${inside?'Außenstelle anlegen':'Duplizieren'}</button><button class="btn" data-place="${esc(id)}">Abbrechen</button></div>
  </div>`);
  const upd=()=>{const n=Math.max(1,Math.min(20,+$('#dupn').value||1)),l=nameSeq($('#dupname').value.trim()||p.name,n);$('#dupprev').textContent=n>1?'Es entstehen: '+(l.length>6?l.slice(0,5).join(', ')+' … '+l[l.length-1]:l.join(', ')):''};
  $('#dupname').addEventListener('input',upd);$('#dupn').addEventListener('input',upd);upd();$('#dupname').select();
  const cnt=()=>{const a=[...document.querySelectorAll('.dupchk')];if($('#dupcnt'))$('#dupcnt').textContent=a.filter(x=>x.checked).length+' von '+a.length+' ausgewählt'};
  $('#dupitems')?.addEventListener('change',e=>{$('#duplist').hidden=!e.target.checked;cnt()});
  $('#duplist')?.addEventListener('change',cnt);
  $('#duplist')?.addEventListener('click',e=>{const b=e.target.closest('[data-dupall]');if(!b)return;document.querySelectorAll('.dupchk').forEach(x=>x.checked=b.dataset.dupall==='1');cnt()});
}
const newTag=()=>'K-'+uuid().replace(/-/g,'').slice(0,8).toUpperCase();
async function dupPlaceGo(id){
  const p=placeById(id);if(!p)return;const first=$('#dupname').value.trim();if(!first)return toast('Bitte einen Namen eingeben.');
  const n=Math.max(1,Math.min(20,+$('#dupn').value||1)),names=nameSeq(first,n),withItems=!!$('#dupitems')?.checked,inside=$('#dupf')?.dataset.mode==='in',top=inside?id:(p.parent_id||null);
  const sib=new Set(kids(top).map(x=>low(x.name))),clash=names.filter(x=>sib.has(low(x)));
  if(clash.length)return toast('Diesen Namen gibt es hier schon: '+clash.slice(0,3).join(', '));
  const btn=document.querySelector('[data-act=dupplacego]');if(btn){btn.disabled=true;btn.textContent='Wird angelegt …'}
  const byDepth=[],itemRows=[],firstIds=[],pick=new Set([...document.querySelectorAll('.dupchk:checked')].map(x=>x.value)),src=withItems?copyable(id).filter(i=>pick.has(i.id)):[];
  for(const nm of names){const map=new Map();
    const walk=(oid,newParent,d,name)=>{const nid=uuid();map.set(oid,nid);(byDepth[d]=byDepth[d]||[]).push({id:nid,parent_id:newParent,name});kids(oid).forEach(k=>walk(k.id,nid,d+1,k.name))};
    walk(id,top,0,nm);firstIds.push(map.get(id));
    for(const it of src){const r={id:uuid(),name:it.name,maker:it.maker||'',model:it.model||'',serial:'',tag:isBulk(it)?it.tag:newTag(),batch:'',category:it.category||'Sonstiges',place_id:map.get(it.placeId),person_id:null,first_use:null,expiry:null,interval_months:+it.interval||12,notes:'',retired:false,made:null,life_years:it.life??null,manual_url:it.manual||'',image_url:it.image||'',qty:it.qty??null,catalog_id:it.catalogId||null};stripCS(r);
      if(!lifeOk)LIFE_COLS.forEach(k=>delete r[k]);if(!imgOk)delete r.image_url;if(!qtyOk)delete r.qty;itemRows.push(r)}}
  const fail=async e=>{await loadAll();if(btn){btn.disabled=false;btn.textContent='Duplizieren'}toast('Duplizieren fehlgeschlagen: '+dbErr(e))};
  for(const rows of byDepth){const {error}=await sb.from(T_PL).insert(rows);if(error)return fail(error)}
  for(let i=0;i<itemRows.length;i+=200){const {error}=await sb.from(T_ITEMS).insert(itemRows.slice(i,i+200));if(error)return fail(error)}
  await loadAll();
  toast(names.length===1?'„'+names[0]+'“ angelegt'+(itemRows.length?' · '+itemRows.length+' Produkte kopiert':''):names.length+' Kopien angelegt'+(itemRows.length?' · '+itemRows.length+' Produkte kopiert':''));
  showPlace(firstIds[0]);
}
// Ebene dazwischen einfügen: neuer Ordner unter diesem Ort, gewählte Unterordner (und Produkte) rutschen eine Ebene tiefer
function midPlaceView(id){
  const p=placeById(id);if(!p)return;const ks=kids(id),direct=items.filter(i=>i.placeId===id&&!i.personId);
  openPanel(`<div class="ph"><h3>Ebene einfügen in „${esc(p.name)}“</h3><button class="btn sm" data-place="${esc(id)}">Abbrechen</button></div><div class="pb">
  <p class="crumbs">${esc(pathText(id))}</p>
  <p>Es entsteht ein neuer Ordner direkt unter „${esc(p.name)}“. Was du unten anhakst, rutscht samt allen Unterordnern und Produkten eine Ebene tiefer in den neuen Ordner.</p>
  <form class="f" id="midf" onsubmit="return false">
    <label class="l w">Name des neuen Ordners<input id="midname" required placeholder="z. B. Gebäude A, Halle 2, Fahrzeughalle"></label>
    ${ks.length?`<div class="duplist w"><div class="dupbar"><span>Diese Ordner hineinschieben</span><button type="button" class="linkbtn" data-midall="1">alle</button><button type="button" class="linkbtn" data-midall="0">keine</button></div>
    ${ks.map(k=>{const n=itemsAt(k.id).length;return `<label class="duprow"><input type="checkbox" class="midchk" value="${esc(k.id)}" checked><span>${esc(k.name)}<small>${n} Produkt${n===1?'':'e'}${kids(k.id).length?' · '+kids(k.id).length+' Unterordner':''}</small></span></label>`}).join('')}</div>`:''}
    ${direct.length?`<label class="chk1 w"><input type="checkbox" id="miditems" checked> ${direct.length===1?'Auch das Produkt, das':'Auch die '+direct.length+' Produkte, die'} direkt in „${esc(p.name)}“ ${direct.length===1?'liegt':'liegen'}, hineinschieben</label>`:''}
  </form>
  <p class="hint">Vorschau: <span id="midprev"></span></p>
  <div class="acts" style="margin-top:16px"><button class="btn pri" data-act="midplacego" data-id="${esc(id)}">Einfügen</button><button class="btn" data-place="${esc(id)}">Abbrechen</button></div>
  </div>`);
  const prev=()=>{const nm=$('#midname').value.trim()||'Neuer Ordner',sel=[...document.querySelectorAll('.midchk:checked')].map(x=>placeById(x.value)?.name);$('#midprev').textContent=p.name+' › '+nm+(sel.length?' › '+(sel.length>3?sel.slice(0,3).join(' / ')+' …':sel.join(' / ')):'')};
  $('#midf').addEventListener('input',prev);$('#midf').addEventListener('change',prev);
  $('#midf').addEventListener('click',e=>{const b=e.target.closest('[data-midall]');if(!b)return;document.querySelectorAll('.midchk').forEach(x=>x.checked=b.dataset.midall==='1');prev()});
  prev();$('#midname').focus();
}
async function midPlaceGo(id){
  const p=placeById(id);if(!p)return;const nm=$('#midname').value.trim();if(!nm)return toast('Bitte einen Namen für den neuen Ordner eingeben.');
  const move=[...document.querySelectorAll('.midchk:checked')].map(x=>x.value),withItems=!!$('#miditems')?.checked;
  if(kids(id).some(k=>low(k.name)===low(nm)&&!move.includes(k.id)))return toast('Diesen Namen gibt es in „'+p.name+'“ schon.');
  if(kids(id).some(k=>low(k.name)===low(nm)))return toast('Ein Ordner, der hineinrutscht, heißt schon so. Bitte anderen Namen wählen.');
  const btn=document.querySelector('[data-act=midplacego]');if(btn)btn.disabled=true;
  const nid=uuid(),fail=async e=>{await loadAll();if(btn)btn.disabled=false;toast('Einfügen fehlgeschlagen: '+dbErr(e))};
  let r=await sb.from(T_PL).insert({id:nid,parent_id:id,name:nm});if(r.error)return fail(r.error);
  if(move.length){r=await sb.from(T_PL).update({parent_id:nid}).in('id',move);if(r.error)return fail(r.error)}
  if(withItems){const direct=items.filter(i=>i.placeId===id&&!i.personId),single=direct.filter(i=>!isBulk(i)||i.transferId),bulk=direct.filter(i=>isBulk(i)&&!i.transferId);
    if(single.length){r=await sb.from(T_ITEMS).update({place_id:nid}).in('id',single.map(i=>i.id));if(r.error)return fail(r.error)}
    for(const i of bulk){r=await sb.rpc('pb_bulk_move',{item:i.id,n:i.qty,at:nid});if(r.error)return fail(r.error)}}
  treeOpen.add(id);treeOpen.add(nid);saveOpen();
  await loadAll();toast('„'+nm+'“ eingefügt'+(move.length?' · '+move.length+' Ordner eine Ebene tiefer':''));showPlace(nid);
}
// Ordner umbenennen und löschen (auch mit Inhalt: Produkte wandern vorher in einen anderen Ordner)
function canDelPlace(id){return lvl()>=3&&placeAllowed(id)&&!(limited()&&myPlaceIds().includes(id))}
async function renamePlace(id,n){n=String(n||'').trim();const p=placeById(id);if(!n||!p||n===p.name)return;
  const {error}=await sb.from(T_PL).update({name:n}).eq('id',id);
  if(error)return toast(/duplicate|23505/.test((error.code||'')+(error.message||''))?'Diesen Namen gibt es hier schon.':dbErr(error));
  p.name=n;toast('Umbenannt in „'+n+'“');render();showPlace(id)}
function delInfo(id){const S=subtree(id);return {S,its:items.filter(i=>i.placeId&&S.has(i.placeId)),busy:xfers.filter(t=>t.status==='active'&&t.to_place&&S.has(t.to_place))}}
function delPlaceView(id){
  const p=placeById(id);if(!p)return;const {S,its,busy}=delInfo(id),sub=S.size-1;
  const what=[sub?sub+' Unterordner':'',its.length?its.length+' Produkt'+(its.length===1?'':'e'):''].filter(Boolean).join(' und ');
  openPanel(`<div class="ph"><h3>„${esc(p.name)}“ löschen</h3><button class="btn sm" data-place="${esc(id)}">Abbrechen</button></div><div class="pb">
  <p class="crumbs">${esc(pathText(id))}</p>
  ${busy.length?`<p class="note">Das geht gerade nicht: ${busy.length===1?'Eine Lieferung bzw. ein Verleih ist':busy.length+' Lieferungen bzw. Verleihe sind'} noch an diesen Ordner unterwegs. Erst bestätigen oder zurückbuchen, dann löschen.</p>`:`
  <p>${what?`Darin: <b>${esc(what)}</b>.`:'Der Ordner ist leer.'}${sub?' Die Unterordner werden mitgelöscht.':''}</p>
  ${its.length?`<label class="l">Die Produkte kommen nach${placePick('delto',p.parent_id||'',{empty:p.parent_id?null:'– bitte wählen –',exclude:S})}</label>
  <p class="hint" style="margin:6px 0 0">Prüfungen, Fotos und Verlauf der Produkte bleiben erhalten. Im Verlauf steht, wohin sie verschoben wurden.</p>`:''}
  <div class="acts" style="margin-top:20px"><button class="btn danger" data-act="delplacego" data-id="${esc(id)}">${what?'Ordner löschen und Produkte verschieben':'Ordner löschen'}</button><button class="btn" data-place="${esc(id)}">Abbrechen</button></div>`}
  </div>`);
}
async function delPlaceGo(id){
  const p=placeById(id);if(!p)return;const {S,its,busy}=delInfo(id);if(busy.length)return;
  const to=$('#delto')?.value||null;if(its.length&&!to)return toast('Bitte wählen, wohin die Produkte kommen.');
  const btn=document.querySelector('[data-act=delplacego]');if(btn)btn.disabled=true;
  const single=its.filter(i=>!isBulk(i)||i.transferId),bulk=its.filter(i=>isBulk(i)&&!i.transferId);
  if(single.length){const {error}=await sb.from(T_ITEMS).update({place_id:to}).in('id',single.map(i=>i.id));if(error){if(btn)btn.disabled=false;return toast(dbErr(error))}}
  for(const i of bulk){const {error}=await sb.rpc('pb_bulk_move',{item:i.id,n:i.qty,at:to});if(error){await loadAll();return toast(dbErr(error))}}
  const order=[...S].sort((a,b)=>chainOf(b).length-chainOf(a).length);
  for(const x of order){const {error}=await sb.from(T_PL).delete().eq('id',x);if(error){await loadAll();return toast('Löschen fehlgeschlagen: '+dbErr(error))}}
  const name=p.name,back=to||p.parent_id;if(S.has(placeF))placeF='';
  await loadAll();toast('„'+name+'“ gelöscht'+(its.length?' · '+its.length+' Produkt'+(its.length===1?'':'e')+' nach '+pathText(to):''));
  if(back&&placeById(back))showPlace(back);else closePanel();
}
async function personAction(act,id){
  if(act==='mgperson'){const to=$('#mgperson').value;if(!to)return toast('Bitte ein Ziel wählen.');
    let r=await sb.from(T_ITEMS).update({person_id:to}).eq('person_id',id);if(r.error)return toast(dbErr(r.error));
    r=await sb.from(T_PE).delete().eq('id',id);if(r.error)return toast(dbErr(r.error));
    toast('Zusammengeführt');await loadAll();showPerson(to);}
  else if(act==='delperson'){const b=document.querySelector('[data-act=delperson]');if(!b.dataset.sure){b.dataset.sure='1';b.textContent='Wirklich löschen?';return}
    const {error}=await sb.from(T_PE).delete().eq('id',id);if(error)return toast(dbErr(error));
    people=people.filter(x=>x.id!==id);closePanel();toast('Person gelöscht');render();}
}
async function loadMoves(id){
  const box=$('#moves');if(!box)return;
  const {data,error}=await sb.from(T_MV).select('*').eq('item_id',id).order('at',{ascending:false}).limit(300);
  if(!$('#moves'))return;
  if(error||!data||!data.length){box.innerHTML='<p class="sub" style="margin:0">Noch keine Einträge.</p>';return}
  // statt der laufenden Nummer im ganzen Programm: die wievielte Ausgabe dieses Produkts
  const ord=new Map();for(const m of data.slice().reverse())for(const x of String(m.to_text||'').matchAll(/Ausgabe (\d+)/g))if(!ord.has(x[1]))ord.set(x[1],ord.size+1);
  const nx=t=>String(t||'').replace(/Ausgabe (\d+)/g,(_,n)=>ord.get(n)+'. Ausgabe').replace(/ · Rücknahme \d+/,' · Rücknahme');
  box.innerHTML=`<ul class="hist">${data.slice(0,40).map(m=>`<li><b class="nowrap">${fmt(ds(new Date(m.at)))}</b><p>${m.from_text==='angelegt'?'Angelegt'+(m.to_text?': '+esc(nx(m.to_text)):''):esc(m.from_text||'ohne Ort')+' → '+esc(nx(m.to_text)||'ohne Ort')}${m.by_name?' · '+esc(m.by_name):''}</p></li>`).join('')}</ul>`;
}

/* ---------- Drucken: Etiketten, Ausgabeprotokoll, Inventurliste ---------- */
function printSheet(html){$('#print').innerHTML=html;document.body.classList.add('printing');setTimeout(()=>{window.print()},80)}
addEventListener('afterprint',()=>{document.body.classList.remove('printing');$('#print').innerHTML=''});
function printItemLabels(ids){
  const its=ids.map(id=>items.find(i=>i.id===id)).filter(Boolean);if(!its.length)return;
  printSheet(`<div class="labels">${its.map(i=>`<div class="lab"><div class="lqr">${qrSvg(appLink(i))}</div><div><b>${esc(i.name)}</b><span>${esc(i.tag||i.serial)}</span><small>Prüfbuch</small></div></div>`).join('')}</div>`);
}
function printPlaceLabels(ids){
  printSheet(`<div class="labels big">${ids.map(id=>{const d=chainOf(id).length;return `<div class="lab"><div class="lqr">${qrSvg(placeLink(id))}</div><div><small>${esc(levelName(d-1))}</small><b>${esc(placeById(id)?.name||'')}</b><span>${esc(pathText(id))}</span><small>Prüfbuch · Ort scannen</small></div></div>`}).join('')}</div>`);
}
function printReport(list,scope){
  const its=list.slice().sort((a,b)=>a.name.localeCompare(b.name,'de',{numeric:true}));
  if(!its.length)return toast('Keine Produkte in dieser Auswahl.');
  const key=i=>i.transferId?'~'+lentText(i):i.personId?'Persönlich: '+personName(i.personId):i.placeId?pathText(i.placeId):'Ohne Ort';
  const groups={};its.forEach(i=>(groups[key(i)]=groups[key(i)]||[]).push(i));
  const names=Object.keys(groups).sort((a,b)=>(a==='Ohne Ort')-(b==='Ohne Ort')||(a[0]==='~')-(b[0]==='~')||a.localeCompare(b,'de',{numeric:true}));
  const c={ok:0,soon:0,over:0,lock:0,ret:0};its.forEach(i=>c[grp(status(i).k)]++);
  const pcs=its.reduce((a,i)=>a+(isBulk(i)?i.qty:1),0);
  const row=(i,n)=>{const s=status(i),l=last(i);return `<tr><td>${n}</td><td>${esc(i.name)}${i.category&&i.category!=='Sonstiges'?`<br><small>${esc(i.category)}</small>`:''}</td><td>${esc([i.maker,i.model].filter(Boolean).join(' '))}</td><td>${esc(i.serial||i.tag)}</td><td style="text-align:right">${isBulk(i)?i.qty:1}</td><td>${l?fmt(l.date)+'<br><small>'+esc(RES[l.result]||'')+'</small>':'–'}</td><td>${s.due?fmt(s.due):'–'}</td><td>${i.expiry?fmt(i.expiry):i.life===0?'unbegr.':'–'}</td><td>${esc(s.t)}</td></tr>`};
  let k=0;
  printSheet(`<div class="doc rep"><h1>Bestandsliste Persönliche Schutzausrüstung</h1>
  <table class="kv"><tr><th>Umfang</th><td>${esc(scope)}</td></tr><tr><th>Stand</th><td>${fmt(today())}</td></tr><tr><th>Erstellt von</th><td>${esc(myName())}</td></tr></table>
  <table class="grid sum"><tr><th>Positionen</th><th>Stück gesamt</th><th>Einsatzbereit</th><th>Bald fällig</th><th>Überfällig / offen</th><th>Gesperrt / abgelaufen</th>${c.ret?'<th>Ausgemustert</th>':''}</tr>
  <tr><td>${its.length}</td><td>${pcs}</td><td>${c.ok}</td><td>${c.soon}</td><td>${c.over}</td><td>${c.lock}</td>${c.ret?`<td>${c.ret}</td>`:''}</tr></table>
  ${names.map(g=>`<h2>${esc(g.replace(/^~/,''))} <small>(${groups[g].length} Position${groups[g].length===1?'':'en'})</small></h2>
  <table class="grid"><thead><tr><th>#</th><th>Bezeichnung</th><th>Hersteller / Modell</th><th>Seriennr. / Code</th><th>Menge</th><th>Letzte Prüfung</th><th>Nächste Prüfung</th><th>Lebensdauer bis</th><th>Status</th></tr></thead>
  <tbody>${groups[g].map(i=>row(i,++k)).join('')}</tbody></table>`).join('')}
  <p>Die Liste wurde aus dem Prüfbuch erstellt. Abweichungen zum tatsächlichen Bestand bitte vermerken.</p>
  <div class="sig"><div><span></span>Ort, Datum</div><div><span></span>Erstellt / geprüft von</div><div><span></span>Unterschrift</div></div></div>`);
}
function reportScope(){
  const parts=[];
  if(placeF==='__none')parts.push('ohne Ort');else if(placeF)parts.push(pathText(placeF)+' (mit Unterorten)');
  if(personF==='__stock')parts.push('Lagerbestand');else if(personF==='__unsorted')parts.push('noch einzuräumen');else if(personF==='__lent')parts.push('verliehen');else if(personF==='__transit')parts.push('unterwegs');else if(personF==='__any')parts.push('persönlich zugewiesen');else if(personF)parts.push('Person: '+personName(personF));
  if(filter!=='alle')parts.push('Status: '+(FILTERS.find(f=>f[0]===filter)||['',''])[1]);
  if(query.trim())parts.push('Suche „'+query.trim()+'“');
  return parts.length?parts.join(' · '):(limited()?'Alle aktiven Produkte: '+myPlacesText():'Alle aktiven Produkte');
}
function printHandover(pid){
  const p=personById(pid),its=itemsOf(pid).sort((a,b)=>a.name.localeCompare(b.name,'de'));if(!p)return;
  printSheet(`<div class="doc"><h1>Ausgabeprotokoll persönliche Schutzausrüstung</h1>
  <table class="kv"><tr><th>Empfänger/in</th><td>${esc(p.name)}</td></tr><tr><th>Datum</th><td>${fmt(today())}</td></tr><tr><th>Ausgegeben von</th><td>${esc(myName())}</td></tr></table>
  <table class="grid"><thead><tr><th>#</th><th>Bezeichnung</th><th>Hersteller / Modell</th><th>Seriennummer</th><th>Nächste Prüfung</th><th>Lebensdauer bis</th></tr></thead><tbody>
  ${its.map((i,n)=>{const s=status(i);return `<tr><td>${n+1}</td><td>${esc(i.name)}</td><td>${esc([i.maker,i.model].filter(Boolean).join(' '))}</td><td>${esc(i.serial)}</td><td>${s.due?fmt(s.due):esc(s.t)}</td><td>${i.expiry?fmt(i.expiry):i.life===0?'unbegrenzt':'–'}</td></tr>`}).join('')}</tbody></table>
  <p>Die oben aufgeführte Ausrüstung wurde vollständig und in ordnungsgemäßem Zustand übergeben. Mängel, Beschädigungen und Verlust sind sofort zu melden.</p>
  <div class="sig"><div><span></span>Ort, Datum</div><div><span></span>Unterschrift Ausgabe</div><div><span></span>Unterschrift Empfänger/in</div></div></div>`);
}

/* ---------- Scan-Modi: Suchen, Umlagern, Inventur ---------- */
let scanMode='find', mv={target:null,done:[]}, inv=ls.get('pb.inv')||{placeId:null,found:[],extra:[],unknown:[]};
const saveInv=()=>ls.set('pb.inv',inv);
function placeFromCode(code){try{const u=new URL(String(code).trim());const o=u.searchParams.get('ort');return o&&u.pathname.replace(/\/(index\.html)?$/,'')===location.pathname.replace(/\/(index\.html)?$/,'')?o:null}catch(e){return null}}
function setScanMode(m){
  if(m==='move'&&lvl()<3)m='find';scanMode=m;
  document.querySelectorAll('[data-smode]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.smode===m));
  renderMode();
}
const tgtText=t=>!t?'':t.type==='person'?'Person: '+personName(t.id):pathText(t.id);
function renderMode(){
  const box=$('#modebox');if(!box)return;$('#scanres').hidden=scanMode!=='find';
  if(scanMode==='find'){box.hidden=true;box.innerHTML='';return}
  box.hidden=false;
  if(scanMode==='move'){
    const t=mv.target;
    box.innerHTML=`<h3>Umlagern</h3><p class="sub" style="margin:0 0 10px">1. Ziel wählen oder den QR-Code eines Lagerorts scannen. 2. Produkte nacheinander scannen.</p>
    
    <div style="margin-top:10px">${t?.type==='person'?`<label class="l">Person<select id="mvperson"><option value="">– wählen –</option>${[...people].sort((a,b)=>a.name.localeCompare(b.name,'de')).map(p=>`<option value="${esc(p.id)}"${p.id===t.id?' selected':''}>${esc(p.name)}</option>`).join('')}</select></label>`:ppHtml('m',t?.id||'')}</div>
    <p class="tgt">${t?'Ziel: <b>'+esc(tgtText(t))+'</b>':'Noch kein Ziel gewählt.'}</p>
    ${mv.done.length?`<h4>Umgelagert (${mv.done.length})</h4>${mv.done.map((d,k)=>`<div class="row" style="grid-template-columns:minmax(0,1fr) auto"><span><b>${esc(d.name)}</b><span class="meta">${esc(d.fromText||'ohne Ort')} → ${esc(d.toText)}</span></span>${d.undone?`<span class="meta">${d.prev?.bulk?'':'rückgängig'}</span>`:`<button class="btn sm" data-mvundo="${k}">Rückgängig</button>`}</div>`).join('')}`:''}`;
  }else{
    const pid=inv.placeId,exp=pid?itemsAt(pid).filter(i=>!i.retired&&!i.transferId):[],found=new Set(inv.found),lent=pid?itemsAt(pid).filter(i=>!i.retired&&i.transferId):[];
    const miss=exp.filter(i=>!found.has(i.id)),ok=exp.filter(i=>found.has(i.id));
    box.innerHTML=`<h3>Inventur</h3><p class="sub" style="margin:0 0 10px">Ort wählen oder seinen QR-Code scannen, dann alle Produkte dort scannen.</p>
    ${ppHtml('i',pid||'',{noNew:true})}
    ${pid?`<div class="invfig"><div><b>${ok.length}</b><span>von ${exp.length} gefunden</span></div><div><b>${miss.length}</b><span>fehlen</span></div><div><b>${inv.extra.length+inv.unknown.length}</b><span>falscher Ort / unbekannt</span></div></div>
    ${miss.length?`<h4>Fehlt noch (${miss.length})</h4>${miss.map(i=>`<div class="row" style="grid-template-columns:minmax(0,1fr) auto"><button class="nm" data-open="${esc(i.id)}">${esc(i.name)}<span class="meta">${esc(i.serial)} · ${esc(pathText(i.placeId))}</span></button><button class="btn sm" data-invok="${esc(i.id)}">Von Hand abhaken</button></div>`).join('')}`:exp.length?'<p class="tgt"><b>Alles gefunden.</b></p>':''}
    ${inv.extra.length?`<h4>Gehört woanders hin (${inv.extra.length})</h4>${inv.extra.map(id=>{const i=items.find(x=>x.id===id);return i?`<div class="row" style="grid-template-columns:minmax(0,1fr) auto"><button class="nm" data-open="${esc(i.id)}">${esc(i.name)}<span class="meta">laut Prüfbuch: ${esc(whereText(i)||'ohne Ort')}</span></button>${lvl()>=3?`<button class="btn sm" data-invmove="${esc(i.id)}">Hierher umlagern</button>`:''}</div>`:''}).join('')}`:''}
    ${inv.unknown.length?`<h4>Unbekannte Codes (${inv.unknown.length})</h4>${inv.unknown.map(c=>`<div class="row" style="grid-template-columns:minmax(0,1fr) auto"><span style="overflow-wrap:anywhere">${esc(c)}</span>${lvl()>=3?`<button class="btn sm" data-newcode="${esc(c)}">Anlegen</button>`:''}</div>`).join('')}`:''}
    ${lent.length?`<h4>Verliehen / unterwegs, nicht hier (${lent.length})</h4>${lent.map(i=>`<div class="row" style="grid-template-columns:minmax(0,1fr)"><button class="nm" data-open="${esc(i.id)}">${esc(i.name)}<span class="meta">${esc(lentText(i))}</span></button></div>`).join('')}`:''}
    ${ok.length?`<details><summary>Gefunden (${ok.length})</summary>${ok.map(i=>`<div class="row" style="grid-template-columns:minmax(0,1fr)"><span>${esc(i.name)} <span class="meta">${esc(i.serial)}</span></span></div>`).join('')}</details>`:''}
    <div class="acts" style="margin-top:14px"><button class="btn sm" data-act="invprint">Ergebnis drucken</button><button class="btn sm" data-act="invreset">Neu beginnen</button></div>`:''}`;
  }
}
async function moveItem(it,t,n){
  if(isBulk(it)){
    if(t.type!=='place'||!t.id){toast('Mengenartikel nur an Lagerorte umlagern.');return false}
    const {error}=await sb.rpc('pb_bulk_move',{item:it.id,n:n||it.qty,at:t.id});
    if(error){toast(xErr(error));return false}
    lastBulkPlace=t.id;ls.set('pb.bulkplace',t.id);await loadAll();return {bulk:true};
  }
  const prev={placeId:it.placeId,personId:it.personId};
  const nu={...it,placeId:t.type==='place'?t.id:null,personId:t.type==='person'?t.id:null};
  const i=items.findIndex(x=>x.id===it.id);items[i]=nu;
  const {error}=await sb.from(T_ITEMS).update({place_id:nu.placeId,person_id:nu.personId}).eq('id',it.id);
  if(error){items[i]=it;toast(dbErr(error));return false}
  if(it.setId){const os=setMembers(it.setId).filter(x=>x.id!==it.id&&!x.transferId&&!x.retired&&((x.placeId||null)!==nu.placeId||(x.personId||null)!==nu.personId));
    if(os.length){const r=await sb.from(T_ITEMS).update({place_id:nu.placeId,person_id:nu.personId}).in('id',os.map(x=>x.id));if(!r.error){os.forEach(x=>{x.placeId=nu.placeId;x.personId=nu.personId});toast('Set „'+(setById(it.setId)?.name||'Set')+'“ mitgenommen ('+os.length+' weitere)')}}}
  render();return prev;
}
async function moveScan(code){
  const pl=placeFromCode(code);
  if(pl){if(!placeById(pl))return toast('Unbekannter Ort.');mv.target={type:'place',id:pl};renderMode();toast('Ziel: '+pathText(pl));return}
  if(!mv.target)return toast('Bitte zuerst ein Ziel wählen oder den QR-Code eines Lagerorts scannen.');
  const it=findCode(code,i=>isBulk(i)&&!i.transferId&&i.placeId!==mv.target.id&&placeAllowed(i.placeId));if(!it)return toast('Unbekannter Code: '+parseCode(code).serial);
  if((mv.target.type==='place'&&it.placeId===mv.target.id&&!it.personId)||(mv.target.type==='person'&&it.personId===mv.target.id))return toast('„'+it.name+'“ ist schon dort.');
  let n=null;if(isBulk(it)){const a=prompt('Wie viele Stück „'+it.name+'“ nach '+tgtText(mv.target)+' umlagern? (Bestand '+whereText(it)+': '+it.qty+')',String(it.qty));if(a===null)return;n=parseInt(a,10);if(!(n>0&&n<=it.qty))return toast('Bitte 1 bis '+it.qty+' eingeben.')}
  const fromText=whereText(it),prev=await moveItem(it,mv.target,n);if(!prev)return;
  if(navigator.vibrate)navigator.vibrate(60);
  mv.done.unshift({id:it.id,name:(n?n+' × ':'')+it.name,fromText,toText:tgtText(mv.target),prev,undone:!!prev.bulk});renderMode();toast('„'+it.name+'“ → '+tgtText(mv.target));
}
function invScan(code){
  const pl=placeFromCode(code);
  if(pl){if(!placeById(pl))return toast('Unbekannter Ort.');if(pl!==inv.placeId){inv={placeId:pl,found:[],extra:[],unknown:[]};saveInv()}renderMode();return toast('Inventur: '+pathText(pl))}
  if(!inv.placeId)return toast('Bitte zuerst den Ort wählen oder seinen QR-Code scannen.');
  const it=findCode(code,i=>!i.transferId&&!i.personId&&i.placeId&&subtree(inv.placeId).has(i.placeId));if(navigator.vibrate)navigator.vibrate(60);
  if(!it){const c=parseCode(code).raw;if(!inv.unknown.includes(c))inv.unknown.push(c);saveInv();renderMode();return toast('Unbekannter Code')}
  const here=!it.personId&&it.placeId&&subtree(inv.placeId).has(it.placeId);
  if(here){if(!inv.found.includes(it.id))inv.found.push(it.id);toast('✓ '+it.name)}
  else{if(!inv.extra.includes(it.id))inv.extra.push(it.id);toast('„'+it.name+'“ gehört laut Prüfbuch nach '+(whereText(it)||'nirgendwo'))}
  saveInv();renderMode();
}
function printInv(){
  const pid=inv.placeId;if(!pid)return;const exp=itemsAt(pid).filter(i=>!i.retired&&!i.transferId),found=new Set(inv.found);
  const L=(t,arr,f)=>arr.length?`<h2>${t} (${arr.length})</h2><table class="grid"><tbody>${arr.map(f).join('')}</tbody></table>`:'';
  printSheet(`<div class="doc"><h1>Inventur: ${esc(pathText(pid))}</h1><p>${fmt(today())} · ${esc(myName())} · ${exp.filter(i=>found.has(i.id)).length} von ${exp.length} gefunden</p>
  ${L('Fehlt',exp.filter(i=>!found.has(i.id)),i=>`<tr><td>${esc(i.name)}</td><td>${esc(i.serial)}</td><td>${esc(pathText(i.placeId))}</td></tr>`)}
  ${L('Gehört woanders hin',inv.extra.map(id=>items.find(x=>x.id===id)).filter(Boolean),i=>`<tr><td>${esc(i.name)}</td><td>${esc(i.serial)}</td><td>${esc(whereText(i))}</td></tr>`)}
  ${L('Unbekannte Codes',inv.unknown,c=>`<tr><td>${esc(c)}</td></tr>`)}
  ${L('Gefunden',exp.filter(i=>found.has(i.id)),i=>`<tr><td>${esc(i.name)}</td><td>${esc(i.serial)}</td><td>${esc(pathText(i.placeId))}</td></tr>`)}</div>`);
}

/* ---------- Ausgabe an Standorte, Verleih, Wareneingang ---------- */
const T_TR='pb_transfers', T_TI='pb_transfer_items', T_DOC='pb_docs', T_ST='pb_place_staff';
let xfers=[], xitems=[], docs=[], xferOk=true, outTab='korb', lastOut=null, rcptCtx=null, rcptQ='', histKind='alle';
let basket=Object.assign({ids:[],mode:'issue',target:'',who:'',at:'',due:'',note:'',confirm:true,q:{}},ls.get('pb.basket')||{});if(!basket.q)basket.q={};
const bq=i=>{const n=parseInt(basket.q[i.id],10);return Math.max(1,Math.min(i.qty||1,n>0?n:1))};
const cntText=(ids,qtys)=>{if(!qtys)return ids.length===1?'1 Produkt':ids.length+' Produkte';const pc=qtys.reduce((a,q)=>a+(q??1),0);return ids.length===1?pc+' Stück':ids.length+' Positionen ('+pc+' Stück)'};
const qtysFor=ids=>{const its=ids.map(id=>items.find(i=>i.id===id));return its.some(isBulk)?its.map(i=>isBulk(i)?bq(i):null):null};
const saveBasket=()=>ls.set('pb.basket',basket);
const curOut=()=>outTab==='korb'&&lvl()<3?'verliehen':outTab;
const xferById=id=>xfers.find(t=>t.id===id)||null;
const xItemsOf=tid=>xitems.filter(x=>x.transfer_id===tid);
const loanTo=t=>[t.borrower,t.to_place?pathText(t.to_place):''].filter(Boolean).join(' · ')||'?';
const loanOf=it=>it&&it.transferId?xferById(it.transferId):null;
const lentText=it=>{if(!it||!it.transferId)return '';const t=loanOf(it);return t&&t.kind==='issue'?'Unterwegs nach '+(t.to_place?pathText(t.to_place):'?'):'Verliehen an '+(t?loanTo(t):'?')};
const isTransit=i=>!!i.transferId&&loanOf(i)?.kind==='issue';
const isLent=i=>!!i.transferId&&!isTransit(i);
let staff=[], staffOk=false;
const activeIssues=()=>xfers.filter(t=>t.kind==='issue'&&t.status==='active');
const transitItems=()=>items.filter(isTransit);
const staffChain=pid=>{const ids=chainOf(pid).map(p=>p.id);return staff.filter(s=>ids.includes(s.place_id))};
// Empfang bestätigen: nur Ausgabeberechtigte und Standortverantwortliche des Ziel-Standorts (der Gesamtadmin nicht);
// sind für den Ort Zuständige eingetragen, nur diese
const confirmers=pid=>{const ids=chainOf(pid).map(p=>p.id),st=staffChain(pid),ok=r=>r&&['admin','issuer'].includes(r.role);
  if(st.length)return [...new Set(st.map(s=>s.user_id))].map(u=>team.find(r=>r.user_id===u)).filter(ok);
  return [...new Set(userPlaces.filter(u=>ids.includes(u.place_id)).map(u=>u.user_id))].map(u=>team.find(r=>r.user_id===u)).filter(ok)};
const canReceive=t=>{if(!t||!t.to_place||!['admin','issuer'].includes(role))return false;const ids=chainOf(t.to_place).map(p=>p.id),st=staffChain(t.to_place);
  return st.length?st.some(s=>s.user_id===user?.id):userPlaces.some(u=>u.user_id===user?.id&&ids.includes(u.place_id))};
const toConfirm=()=>activeIssues().filter(canReceive);
const receiverText=t=>{const st=staffChain(t.to_place);if(st.length)return [...new Set(st.map(s=>s.name||'?'))].join(', ');const c=confirmers(t.to_place);return c.length?c.map(r=>r.name||r.email||'?').join(', '):'Ausgabeberechtigte und Standortverantwortliche des Ziel-Standorts'};
const fromLabel=t=>t.from_place&&placeById(t.from_place)?pathText(t.from_place):(xItemsOf(t.id)[0]?.from_text||'–');
const tDay=t=>fmt(ds(new Date(t.created_at)));
const overdue=t=>t.kind==='loan'&&t.status==='active'&&t.due&&pd(t.due)<today();
const activeLoans=()=>xfers.filter(t=>t.kind==='loan'&&t.status==='active').sort((a,b)=>(a.due||'9999')<(b.due||'9999')?-1:(a.due||'9999')>(b.due||'9999')?1:a.no-b.no);
const lentItems=()=>items.filter(isLent);
const receiptsOf=itemId=>xitems.filter(x=>x.item_id===itemId).map(x=>xferById(x.transfer_id)).filter(t=>t&&t.kind==='receipt');
const rowG='style="grid-template-columns:minmax(0,1fr) auto"';
async function loadXfers(){
  const [a,b,c,d]=await Promise.all([allRows(()=>sb.from(T_TR).select('*').order('created_at',{ascending:false}).order('id')),allRows(()=>sb.from(T_TI).select('*').order('transfer_id').order('item_id')),allRows(()=>sb.from(T_DOC).select('*').order('created_at').order('id')),sb.from(T_ST).select('*')]);
  staffOk=!d.error;staff=d.error?[]:(d.data||[]);
  if(a.error||b.error){xferOk=false;xfers=[];xitems=[];docs=[];return}
  xferOk=true;xitems=b.data||[];
  // Ausgaben/Verleihe, deren Produkte alle gelöscht wurden, nirgends mehr anzeigen (Wareneingänge bleiben wegen der Belege)
  {const has=new Set(xitems.map(x=>x.transfer_id));xfers=(a.data||[]).filter(t=>t.kind==='receipt'||has.has(t.id))}
  docs=c.error?[]:(c.data||[]);
}
function xErr(e){
  const m=(e&&e.message)||'';
  if(/pb_issue|pb_loan|function|schema cache/i.test(m)&&/not find|does not exist|schema cache/i.test(m))return 'Noch nicht eingerichtet: bitte ausgabe-verleih.sql in Supabase ausführen.';
  if(/pb_can_confirm/.test(m))return 'Noch nicht eingerichtet: bitte empfang-bestaetigen.sql in Supabase ausführen.';
  if(/pb_issue_receive|pb_issue_cancel/.test(m))return 'Noch nicht eingerichtet: bitte lieferung-bestaetigen.sql in Supabase ausführen.';
  if(/pb_qty|pb_bulk_move|qtys/.test(m)&&/not find|does not exist|schema cache/i.test(m))return 'Noch nicht eingerichtet: bitte mengen-standorte.sql in Supabase ausführen.';
  if(/Verliehen|verliehen|unterwegs|ausgemustert|Bitte |Keine Produkte|nicht gefunden|Nur Admins|Nur Zuständige|abgeschlossen|Ziel-Standort|App-Funktionen|Dafür fehlen|Stück|Mengenartikel|Bestand|Standort/.test(m))return m;
  return dbErr(e);
}

/* Korb: Produkte sammeln, dann ausgeben oder verleihen */
function basketAdd(ids){ids=withSets(ids);let n=0;ids.forEach(id=>{if(!basket.ids.includes(id)&&items.some(i=>i.id===id)){basket.ids.push(id);n++}});saveBasket();return n}
function basketScan(code){
  const it=findCode(code);if(navigator.vibrate)navigator.vibrate(60);
  if(!it){outFind(code.trim());return}
  outFound=[];
  if(basket.ids.includes(it.id)){if(isBulk(it)){basket.q[it.id]=Math.min(it.qty,bq(it)+1);saveBasket();renderOut();toast('„'+it.name+'“: '+bq(it)+' Stück im Korb');return it}toast('„'+it.name+'“ ist schon im Korb');return}
  basket.ids.unshift(it.id);if(isBulk(it))basket.q[it.id]=1;
  {const extra=withSets([it.id]).filter(x=>!basket.ids.includes(x));if(extra.length){basket.ids.push(...extra);toast('Set „'+(setById(it.setId)?.name||'Set')+'“: '+extra.length+' weitere'+(extra.length===1?'s Produkt':' Produkte')+' dazu')}}
  saveBasket();renderOut();
  return it;
  toast(it.transferId?'Achtung: „'+it.name+'“ ist gerade verliehen':it.retired?'Achtung: „'+it.name+'“ ist ausgemustert':'✓ '+it.name+' im Korb');
}
function goBasket(ids){const n=basketAdd(ids);outTab='korb';closePanel();location.hash='#ausgabe';route('ausgabe');renderOut();toast(n?(n===1?'1 Produkt':n+' Produkte')+' in den Korb gelegt':'Schon im Korb')}
// Von wo wurde das Produkt zuletzt ausgegeben?
function origin(i){let best=null;for(const x of xitems){if(x.item_id!==i.id)continue;const t=xfers.find(y=>y.id===x.transfer_id);if(t&&t.kind==='issue'&&t.from_place&&placeById(t.from_place)&&!/^Rücknahme/.test(t.notes||'')&&(!best||t.created_at>best.created_at))best=t}return best?best.from_place:''}
function backGuess(its){const c=new Map();for(const i of its){const o=origin(i);if(o&&o!==i.placeId)c.set(o,(c.get(o)||0)+1)}let b='',n=0;for(const [k,v] of c)if(v>n){b=k;n=v}return b}
async function doBack(btn){
  const ids=basket.ids.filter(id=>items.some(i=>i.id===id));if(!ids.length)return toast('Noch keine Produkte im Korb.');
  const target=ppValue('rb');if(!target)return toast('Bitte wählen, wohin zurückgenommen wird.');
  btn.disabled=true;
  const {data,error}=await sb.rpc('pb_take_back',{ids,target,note:basket.note||''});
  if(error){btn.disabled=false;return toast(/pb_take_back|function|schema cache/i.test(error.message||'')&&!/Rechte|Verliehen|Bitte/.test(error.message||'')?'Zurücknehmen ist noch nicht eingerichtet: Bitte das SQL-Skript ruecknahme-sets.sql in Supabase ausführen.':xErr(error))}
  const tx=cntText(ids,null)+' nach '+pathText(target)+' zurückgenommen.';
  lastOut={kind:'issue',no:data,text:tx};basket={...basket,ids:[],note:'',q:{},back:''};saveBasket();toast(tx);await loadAll();
}
function outBasket(){
  const its=basket.ids.map(id=>items.find(i=>i.id===id)).filter(Boolean);
  if(its.length!==basket.ids.length){basket.ids=its.map(i=>i.id);saveBasket()}
  const m=basket.mode,bad=its.filter(i=>i.transferId||i.retired).length,n=its.length,dis=!n||bad?'disabled':'';
  const nT=n===1?'1 Produkt':n+' Produkte';
  return `${lastOut?`<div class="note ok">${esc(lastOut.text)} <button class="btn sm" data-act="printx" data-no="${esc(lastOut.no)}">${lastOut.kind==='loan'?'Leihschein':'Ausgabeschein'} drucken</button></div>`:''}
  <div class="outgrid"><div>
  <div class="seg outseg" role="group" aria-label="Art"><button type="button" data-outmode="issue" aria-pressed="${m==='issue'}">An Standort ausgeben</button><button type="button" data-outmode="person" aria-pressed="${m==='person'}">Persönlich zuweisen</button><button type="button" data-outmode="back" aria-pressed="${m==='back'}">Zurücknehmen</button><button type="button" data-outmode="loan" aria-pressed="${m==='loan'}">Verleihen</button></div>
  <p class="sub" style="margin:10px 0 12px">${m==='issue'?'Die Produkte gehen an einen Standort oder Ordner. Zwischen verschiedenen Standorten muss der Empfang bestätigt werden, innerhalb eines Standorts wird sofort gebucht.':m==='person'?'Die Produkte kommen in den Ordner der Person (z. B. HQ › Beamte › Kost › K1) und gelten als ihr persönlich zugewiesen. Nur Personen sind wählbar.':m==='back'?'Sachen von Personen oder Standorten zurückholen: Produkte scannen, Ziel wählen (vorgeschlagen ist der Ort, von dem sie ausgegeben wurden). Wird sofort gebucht.':'Die Produkte bleiben in eurem Bestand, sind aber als verliehen markiert, bis sie zurückgebucht werden.'}</p>
  <form class="scanbox" id="outscan"><label for="outsc">Produkte scannen oder suchen</label><div class="scanrow"><input id="outsc" autocomplete="off" placeholder="Code scannen, oder Name / Seriennummer tippen"><button class="btn y">Hinzufügen</button></div>
  <div class="scanbtns"><button type="button" class="btn y sm" data-act="outcam">Kamera: mehrere scannen</button>${'NDEFReader' in window?'<button type="button" class="btn ghost sm" data-act="nfc">NFC lesen</button>':''}</div>
  <small>Oder im Inventar Produkte ankreuzen und „Ausgeben“ wählen.</small></form>
  ${outFound.length?`<div class="found"><p class="hint" style="margin:0 0 4px">${outFound.length} Treffer für „${esc(outFindQ)}“ – antippen zum Hinzufügen:</p>${outFound.slice(0,30).map(i=>`<button class="row fr" data-bskadd="${esc(i.id)}"><span class="nm">${esc(i.name)}<span class="meta">${esc(isBulk(i)?'Bestand '+i.qty+' Stück':sn(i))} · ${esc(whereText(i)||'ohne Ort')}</span></span><b>+</b></button>`).join('')}${outFound.length>30?'<p class="hint">… bitte genauer suchen</p>':''}<button class="btn sm" data-act="outfindx" style="margin-top:8px">Treffer schließen</button></div>`:''}
  <h3 class="h3s">Im Korb (${n})${n?' <button class="btn sm" data-act="basketclear">Korb leeren</button>':''}</h3>
  ${n?its.map(i=>`<div class="row" ${isBulk(i)?'style="grid-template-columns:minmax(0,1fr) auto auto"':rowG}><button class="nm" data-open="${esc(i.id)}">${esc(i.name)}<span class="meta">${esc(isBulk(i)?'Bestand '+i.qty+' Stück':i.serial)} · ${esc(whereText(i)||'ohne Ort')}${i.transferId?' · <b class="warn">'+esc(lentText(i))+'</b>':''}${i.retired?' · <b class="warn">ausgemustert</b>':''}</span></button>${isBulk(i)?`<label class="bql"><input type="number" class="bqin" data-bq="${esc(i.id)}" min="1" max="${i.qty}" step="1" inputmode="numeric" value="${bq(i)}" aria-label="Anzahl"> Stück</label>`:''}<button class="btn sm" data-bskrm="${esc(i.id)}">Entfernen</button></div>`).join(''):'<div class="empty">Noch leer. Produkte scannen oder oben nach Name / Seriennummer suchen.</div>'}
  </div><div class="result">
  ${m==='issue'?`<h3>An Standort ausgeben</h3>
    <p class="sub" style="margin:0 0 6px">Ziel-Standort</p>${ppHtml('o',basket.target||'',{all:true})}
    ${basket.target&&placeById(basket.target)&&kids(basket.target).length?`<p class="hint" style="margin:4px 0 8px">Die Produkte landen direkt in „${esc(placeById(basket.target).name)}“. Dort wählen die Zuständigen beim Einräumen den genauen Lagerort.</p>`:''}
    <label class="l">Notiz (optional)<input id="outnote" value="${esc(basket.note)}" placeholder="z. B. Nachschub Atemschutz"></label>
    ${staffOk&&basket.target&&placeById(basket.target)&&n?`<p class="hint" style="margin:4px 0 0">${needConf(its,basket.target)?'Anderer Standort: Die Produkte sind zuerst „unterwegs“ und werden erst gebucht, wenn am Ziel der Empfang bestätigt ist (dort: '+esc(receiverText({to_place:basket.target}))+').':'Gleicher Standort: Die Produkte werden sofort am Ziel gebucht, ohne Bestätigung.'}</p>`:''}
    <div class="acts" style="margin-top:14px"><button class="btn pri" data-act="doissue" ${dis}>${nT} ausgeben${basket.target&&placeById(basket.target)?' an '+esc(placeById(basket.target).name):''}</button></div>`
  :m==='person'?`<h3>Persönlich zuweisen</h3>
    <label class="l">Person<select id="outpsel"><option value="">– bitte wählen –</option>${[...people].sort((a,b)=>a.name.localeCompare(b.name,'de')).map(p=>`<option value="${esc(p.id)}" ${basket.person===p.id?'selected':''}>${esc(p.name)}${p.place_id&&placeById(p.place_id)?' · '+esc(pathText(p.place_id)):''}</option>`).join('')}</select></label>
    ${basket.person&&personById(basket.person)?(personFolder(personById(basket.person))?`<p class="hint" style="margin:4px 0 8px">Kommt nach ${esc(pathText(personById(basket.person).place_id))}.${staffOk&&n&&needConf(its,personById(basket.person).place_id)?' Anderer Standort: erst nach Empfangsbestätigung gebucht.':''}</p>`:'<p class="hint" style="margin:4px 0 8px">Diese Person hat keinen eigenen Ordner (K… / A…). Die Produkte werden ihr direkt zugewiesen.</p>'):''}
    <div class="acts" style="margin-top:14px"><button class="btn pri" data-act="doassign" ${dis}>${nT} zuweisen${basket.person&&personById(basket.person)?' an '+esc(personName(basket.person)):''}</button></div>`
  :m==='back'?`<h3>Zurücknehmen</h3>
    <p class="sub" style="margin:0 0 6px">Zurück nach</p>${ppHtml('rb',basket.back||backGuess(its)||'',{all:true})}
    ${n&&backGuess(its)?`<p class="hint" style="margin:4px 0 8px">Vorschlag: der Ort, von dem ${n===1?'das Produkt':'die meisten Produkte'} ausgegeben wurde${n===1?'':'n'}.</p>`:''}
    <label class="l">Notiz (optional)<input id="outnote" value="${esc(basket.note)}" placeholder="z. B. Dienstende, Austausch"></label>
    <div class="acts" style="margin-top:14px"><button class="btn pri" data-act="doback" ${dis}>${nT} zurücknehmen</button></div>`
  :`<h3>Verleihen</h3>
    <label class="l">An Person / Firma<span class="sugw"><input id="outwho" value="${esc(basket.who)}" data-sug="borrower" autocomplete="off" placeholder="Name"></span></label>
    <label class="l">An Standort (optional)${placePick('outat',basket.at||'',{empty:'– kein Standort –',all:true})}</label>
    <label class="l">Rückgabe bis (optional)<input type="date" id="outdue" value="${esc(basket.due)}"></label>
    <label class="l">Notiz (optional)<input id="outnote" value="${esc(basket.note)}" placeholder="z. B. für Übung am Samstag"></label>
    <div class="acts" style="margin-top:14px"><button class="btn pri" data-act="doloan" ${dis}>${nT} verleihen</button></div>`}
  ${bad?`<p class="hint" style="color:var(--bad)">${bad===1?'Ein Produkt ist':bad+' Produkte sind'} verliehen, unterwegs oder ausgemustert. Bitte erst entfernen.</p>`:''}
  </div></div>`;
}
async function doIssue(btn){
  const ids=basket.ids.filter(id=>items.some(i=>i.id===id));if(!ids.length)return toast('Noch keine Produkte im Korb.');
  const target=ppValue('o');if(!target)return toast('Bitte den Ziel-Standort wählen.');
  btn.disabled=true;
  const conf=staffOk&&needConf(ids.map(id=>items.find(i=>i.id===id)),target);
  const qtys=qtysFor(ids),args={ids,target,note:basket.note||''};if(staffOk)args.confirm=conf;if(qtys)args.qtys=qtys;
  const {data,error}=await sb.rpc('pb_issue',args);
  if(error){btn.disabled=false;return toast(xErr(error))}
  const nn=cntText(ids,qtys);
  const tx=conf?nn+' unterwegs nach '+pathText(target)+' (Ausgabe '+data+'). Gebucht wird, sobald dort der Empfang bestätigt ist.':nn+' an '+pathText(target)+' ausgegeben (Ausgabe '+data+').';
  lastOut={kind:'issue',no:data,text:tx};basket={...basket,ids:[],note:'',q:{}};saveBasket();toast(tx);await loadAll();
}
// Empfangsbestätigung nur, wenn Produkte den Standort wechseln
const srcPlace=i=>i?.placeId||personById(i?.personId)?.place_id||null;
const needConf=(its,target)=>its.some(i=>{const s=srcPlace(i);return !!s&&siteOf(s)!==siteOf(target)});
let outFound=[],outFindQ='';
function outFind(q){
  const w=low(q).split(/\s+/).filter(Boolean);
  outFindQ=q;outFound=w.length?items.filter(i=>!i.retired&&!basket.ids.includes(i.id)&&w.every(x=>low([i.name,i.maker,i.model,i.serial,i.tag,i.batch,i.category,personName(i.personId)].join(' ')).includes(x))):[];
  if(!outFound.length)toast('Nichts gefunden für „'+q+'“');renderOut();
}
async function doAssign(btn){
  const its=basket.ids.map(id=>items.find(i=>i.id===id)).filter(Boolean);if(!its.length)return toast('Noch keine Produkte im Korb.');
  let pid=basket.person;
  if(pid==='__new'){const nm=($('#outpnew')?.value||'').trim();if(!nm){$('#outpnew')?.focus();return toast('Bitte den Namen der neuen Person eingeben.')}
    btn.disabled=true;const p=await ensurePerson(nm,$('#outpplace')?.value||null);if(!p){btn.disabled=false;return}pid=p.id}
  if(!pid||!personById(pid)){btn.disabled=false;return toast('Bitte die Person wählen.')}
  {const f=personFolder(personById(pid));if(f){btn.disabled=true;const ids0=its.map(i=>i.id),conf=staffOk&&needConf(its,f),qtys=qtysFor(ids0),args={ids:ids0,target:f,note:basket.note||''};if(staffOk)args.confirm=conf;if(qtys)args.qtys=qtys;
    const {data,error}=await sb.rpc('pb_issue',args);if(error){btn.disabled=false;return toast(xErr(error))}
    const tx=cntText(ids0,qtys)+(conf?' unterwegs zu ':' persönlich zugewiesen an ')+personName(pid)+' ('+pathText(f)+')'+(conf?'. Gebucht wird nach der Empfangsbestätigung.':'.');
    lastOut={kind:'issue',no:data,text:tx};basket={...basket,ids:[],note:'',q:{}};saveBasket();toast(tx);await loadAll();return}}
  btn.disabled=true;const pn=personName(pid),ids=[];
  for(const it of its){
    if(isBulk(it)){const list=await splitBulk(it,bq(it),(basket.note?basket.note+' · ':'')+'an '+pn);if(!list){btn.disabled=false;await loadAll();return}ids.push(...list.map(x=>x.id))}
    else ids.push(it.id);
  }
  const {error}=await sb.from(T_ITEMS).update({person_id:pid,place_id:null}).in('id',ids);
  if(error){btn.disabled=false;await loadAll();return toast(xErr(error))}
  const tx=(ids.length===1?'1 Produkt':ids.length+' Produkte')+' an '+pn+' zugewiesen.';
  lastOut=null;basket={...basket,ids:[],q:{},person:pid,pnew:''};saveBasket();toast(tx);await loadAll();showPerson(pid);
}
async function doLoan(btn){
  const ids=basket.ids.filter(id=>items.some(i=>i.id===id));if(!ids.length)return toast('Noch keine Produkte im Korb.');
  const who=($('#outwho')?.value||'').trim(),at=$('#outat')?.value||null,until=$('#outdue')?.value||null;
  if(!who&&!at){$('#outwho')?.focus();return toast('Bitte angeben, an wen verliehen wird.')}
  btn.disabled=true;
  const qtys=qtysFor(ids),args={ids,who,at,until,note:basket.note||''};if(qtys)args.qtys=qtys;
  const {data,error}=await sb.rpc('pb_loan',args);
  if(error){btn.disabled=false;return toast(xErr(error))}
  const tx=cntText(ids,qtys)+' verliehen an '+[who,at?pathText(at):''].filter(Boolean).join(' · ')+(until?' bis '+fmt(until):'')+' (Verleih '+data+').';
  lastOut={kind:'loan',no:data,text:tx};basket={...basket,ids:[],who:'',at:'',due:'',note:'',q:{}};saveBasket();toast(tx);await loadAll();
}

/* Verliehen: Übersicht und Zurückbuchen */
function outLoans(){
  const al=activeLoans();
  return `<p class="sub">Was gerade verliehen ist und an wen. Zurückgebrachte Produkte hier oder per Scan zurückbuchen, dann sind sie wieder normaler Bestand.</p>
  <form class="inrow need2" id="retscan" style="max-width:560px;margin-bottom:18px"><input id="retsc" placeholder="Rückgabe: Code scannen oder tippen" autocomplete="off" aria-label="Code für Rückgabe"><button class="btn sm y">Zurückbuchen</button><button type="button" class="btn sm" data-act="retcam">Kamera</button></form>
  ${al.length?al.map(loanCard).join(''):'<div class="empty">Zurzeit ist nichts verliehen.</div>'}`;
}
function loanCard(t){
  const xs=xItemsOf(t.id),open=xs.filter(x=>!x.back_at),back=xs.filter(x=>x.back_at),od=overdue(t);
  return `<div class="xcard${od?' od':''}"><div class="xh"><div><b>${esc(loanTo(t))}</b> ${od?'<span class="pill p-over">Rückgabe überfällig</span>':''}<span class="meta">Verleih ${t.no} · seit ${tDay(t)}${t.due?' · Rückgabe bis '+fmt(t.due):''}${t.created_name?' · '+esc(t.created_name):''}${t.notes?' · '+esc(t.notes):''}</span></div>
  <div class="acts"><button class="btn sm" data-act="printx" data-id="${esc(t.id)}">Leihschein</button>${open.length>1?`<button class="btn sm pri need2" data-retall="${esc(t.id)}">Alle ${open.length} zurück</button>`:''}</div></div>
  ${open.map(x=>{const i=items.find(y=>y.id===x.item_id);return i?`<div class="row" ${rowG}><button class="nm" data-open="${esc(i.id)}">${esc(i.name)}<span class="meta">${esc(sn(i))} · gehört nach ${esc(whereText(i)||'ohne Ort')}</span></button><button class="btn sm need2" data-ret="${esc(t.id)}" data-item="${esc(i.id)}">Zurück</button></div>`:''}).join('')}
  ${back.length?`<p class="meta" style="margin:8px 0 0">Schon zurück: ${back.map(x=>esc(items.find(y=>y.id===x.item_id)?.name||'gelöschtes Produkt')).join(', ')}</p>`:''}</div>`;
}
async function doReturn(tid,ids){
  const {data,error}=await sb.rpc('pb_loan_return',{t:tid,ids:ids||null});
  if(error){toast(xErr(error));return false}
  toast((data===1?'1 Produkt':data+' Produkte')+' zurückgebucht, wieder im normalen Bestand');await loadAll();return true;
}
function retScan(code){
  const it=findCode(code,i=>isLent(i));if(navigator.vibrate)navigator.vibrate(60);
  if(!it)return toast('Unbekannter Code: '+parseCode(code).serial);
  if(!it.transferId)return toast('„'+it.name+'“ ist nicht verliehen.');
  doReturn(it.transferId,[it.id]);
}

/* Wareneingang mit Lieferschein */
function outReceipts(){
  const q=rcptQ.trim().toLowerCase();
  const rs=xfers.filter(t=>t.kind==='receipt').filter(t=>!q||[t.supplier,t.ref_no,t.notes,'we '+t.no,fmt(t.day)].join(' ').toLowerCase().includes(q)).sort((a,b)=>a.day<b.day?1:a.day>b.day?-1:b.no-a.no);
  return `<p class="sub">Lieferungen vom Hersteller oder Händler: Lieferschein als Foto oder PDF hinterlegen und die zugebuchten Produkte verknüpfen.</p>
  <div class="tools"><input type="search" id="rq" value="${esc(rcptQ)}" placeholder="Suchen nach Lieferant, Bestellnummer, Datum …" aria-label="Wareneingänge durchsuchen"><button class="btn pri sm need3" data-act="newrcpt">+ Wareneingang</button></div>
  ${rs.length?rs.map(t=>{const n=xItemsOf(t.id).length,d=docs.filter(x=>x.transfer_id===t.id).length;return `<div class="row" ${rowG}><button class="nm" data-rcpt="${esc(t.id)}">${esc(t.supplier||'Ohne Lieferant')}${t.ref_no?' · '+esc(t.ref_no):''}<span class="meta">${fmt(t.day)} · ${n} Produkt${n===1?'':'e'} · ${d?d+' Beleg'+(d===1?'':'e'):'<b class="warn">kein Beleg</b>'}${t.to_place?' · '+esc(pathText(t.to_place)):''}</span></button><span class="cnt">WE ${t.no}</span></div>`}).join(''):`<div class="empty">${q?'Keine Treffer.':'Noch keine Wareneingänge.'}</div>`}`;
}
function rcptFields(t){
  t=t||{supplier:'',ref_no:'',day:ds(today()),to_place:ls.get('pb.rcptplace')||'',notes:''};
  return `<div class="f"><label class="l">Lieferant / Hersteller<span class="sugw"><input id="rc-supplier" value="${esc(t.supplier)}" data-sug="supplier" autocomplete="off" placeholder="z. B. Petzl, Händler XY"></span></label>
  <label class="l">Bestell- / Lieferscheinnummer<input id="rc-ref" value="${esc(t.ref_no)}" autocomplete="off"></label>
  <label class="l">Datum<input id="rc-day" type="date" value="${esc(t.day)}"></label>
  <label class="l w">Notiz<input id="rc-notes" value="${esc(t.notes)}" placeholder="z. B. Bestellung Frühjahr, Rechnung folgt"></label></div>
  <p class="sub" style="margin:12px 0 6px">Eingelagert in (Vorschlag für neue Produkte)</p>${ppHtml('r',placeById(t.to_place)?t.to_place:'')}`;
}
function newRcpt(){
  openPanel(`<div class="ph"><h3>Neuer Wareneingang</h3><button class="btn sm" data-act="close">Abbrechen</button></div><form class="pb" id="rcptf">
  ${rcptFields()}
  <label class="l" style="margin-top:14px">Lieferschein (Foto oder PDF, mehrere möglich)<input type="file" id="rc-files" accept="image/*,application/pdf" multiple></label>
  <div class="acts" style="margin-top:18px"><button class="btn pri">Speichern und Produkte zubuchen</button></div></form>`);
  $('#rc-supplier').focus();
}
function readRcpt(){return {supplier:$('#rc-supplier').value.trim(),ref_no:$('#rc-ref').value.trim(),day:$('#rc-day').value||ds(today()),notes:$('#rc-notes').value.trim(),to_place:ppValue('r')||null}}
const docThumb=(d,adm)=>`<span class="pth dtile">${/^image\//.test(d.mime)?`<button type="button" data-doc="${esc(d.id)}" aria-label="Beleg öffnen"><img data-path="${esc(d.path)}" alt="${esc(d.name||'Beleg')}" loading="lazy"></button>`:`<button type="button" class="pdf" data-doc="${esc(d.id)}"><b>PDF</b><small>${esc(d.name||'Lieferschein')}</small></button>`}${adm?`<button type="button" class="pdel" data-docdel="${esc(d.id)}" aria-label="Beleg löschen">×</button>`:''}</span>`;
function showRcpt(id){
  const t=xferById(id);if(!t)return closePanel();openId=null;const adm=lvl()>=3;
  const its=xItemsOf(id).map(x=>items.find(i=>i.id===x.item_id)).filter(Boolean).sort((a,b)=>a.name.localeCompare(b.name,'de')),dd=docs.filter(d=>d.transfer_id===id);
  openPanel(`<div class="ph"><h3>Wareneingang ${t.no}</h3><button class="btn sm" data-act="close">Schließen</button></div><div class="pb">
  <div class="facts">${[['Lieferant',t.supplier],['Bestell-/Lieferscheinnr.',t.ref_no],['Datum',fmt(t.day)],['Eingelagert in',t.to_place?pathText(t.to_place):''],['Erfasst von',t.created_name]].map(([k,v])=>`<div><span>${k}</span><b>${esc(v||'–')}</b></div>`).join('')}</div>
  ${t.notes?`<p style="margin:-6px 0 18px">${esc(t.notes)}</p>`:''}
  <h3 class="h3s">Lieferschein / Belege</h3>
  <div class="pgrid">${dd.map(d=>docThumb(d,adm)).join('')}${adm?`<label class="padd"><span>+ Beleg</span><input type="file" accept="image/*,application/pdf" multiple data-updoc="${esc(id)}"></label>`:''}</div>
  ${!dd.length&&!adm?'<p class="sub">Kein Beleg hinterlegt.</p>':''}
  <h3 class="h3s">Zugebuchte Produkte (${its.length})</h3>
  ${adm?`<form class="inrow" id="rcptscan" data-id="${esc(id)}"><input id="rcsc" placeholder="Code scannen oder tippen" autocomplete="off" aria-label="Code"><button class="btn sm y">Zubuchen</button><button type="button" class="btn sm" data-act="rcptcam" data-id="${esc(id)}">Kamera</button></form>
  <p class="hint" style="margin:6px 0 10px">Bekannte Codes werden verknüpft, neue Codes als neues Produkt angelegt.</p>
  <div class="acts" style="margin:0 0 14px"><button class="btn pri sm" data-rcptnew="${esc(id)}">+ Neues Produkt anlegen</button></div>`:''}
  ${its.length?its.map(i=>`<div class="row" style="grid-template-columns:minmax(0,1fr) auto auto"><button class="nm" data-open="${esc(i.id)}">${esc(i.name)}<span class="meta">${esc(i.serial)} · ${esc(whereText(i)||'ohne Ort')}</span></button>${adm?`<button class="btn sm" data-rcptdup="${esc(id)}" data-item="${esc(i.id)}" title="Weiteres gleiches Produkt zubuchen">+ gleiches</button><button class="btn sm" data-rcptrm="${esc(id)}" data-item="${esc(i.id)}">Entfernen</button>`:pill(status(i))+'<span></span>'}</div>`).join(''):'<div class="empty">Noch keine Produkte zugebucht.</div>'}
  ${adm?`<details class="mgmt"><summary>Wareneingang bearbeiten</summary>${rcptFields(t)}<div class="acts" style="margin-top:12px"><button class="btn sm pri" data-act="rcptsave" data-id="${esc(id)}">Speichern</button><button class="btn danger sm" data-act="rcptdel" data-id="${esc(id)}">Wareneingang löschen</button></div></details>`:''}
  </div>`);
  fillThumbs($('#panel'));
}
async function saveRcpt(f){
  const v=readRcpt();if(!v.supplier&&!v.ref_no)return toast('Bitte Lieferant oder Nummer angeben.');
  const btn=f.querySelector('.btn.pri');btn.disabled=true;
  const row={id:uuid(),kind:'receipt',...v};
  const {data,error}=await sb.from(T_TR).insert(row).select().single();
  if(error){btn.disabled=false;return toast(xErr(error))}
  xfers.unshift(data);if(v.to_place)ls.set('pb.rcptplace',v.to_place);
  const files=[...($('#rc-files')?.files||[])];if(files.length)await uploadDocs(files,data.id);
  toast('Wareneingang '+data.no+' angelegt. Jetzt die Produkte zubuchen.');showRcpt(data.id);renderOut();
}
async function uploadDocs(files,tid){
  let n=0;
  for(const [k,f] of [...files].entries()){
    toast(`Beleg ${k+1} von ${files.length} wird hochgeladen …`);
    try{
      const pdf=f.type==='application/pdf'||/\.pdf$/i.test(f.name||'');
      if(!pdf&&!/^image\//.test(f.type||''))throw new Error('Nur Fotos oder PDF-Dateien');
      const blob=pdf?f:await shrink(f,2400,0.85),mime=pdf?'application/pdf':'image/jpeg';
      if(blob.size>20*1024*1024)throw new Error('Datei ist größer als 20 MB');
      const path='belege/'+tid+'/'+uuid()+(pdf?'.pdf':'.jpg');
      const up=await sb.storage.from(BUCKET).upload(path,blob,{contentType:mime,upsert:false});if(up.error)throw up.error;
      const row={id:uuid(),transfer_id:tid,path,name:f.name||'',mime};
      const {error}=await sb.from(T_DOC).insert(row);if(error){await sb.storage.from(BUCKET).remove([path]);throw error}
      docs.push({...row,created_at:new Date().toISOString()});if(!pdf)photoUrls[path]=URL.createObjectURL(blob);n++;
    }catch(e){toast('Beleg konnte nicht hochgeladen werden: '+(/mime|content type|not supported/i.test(e.message||'')?'PDF ist noch nicht erlaubt, bitte ausgabe-verleih.sql ausführen.':(e.message||e)));return n}
  }
  toast(n===1?'Beleg gespeichert':n+' Belege gespeichert');return n;
}
async function openDoc(id){
  const d=docs.find(x=>x.id===id);if(!d)return;
  const w=window.open('','_blank');
  const {data,error}=await sb.storage.from(BUCKET).createSignedUrl(d.path,3600);
  if(error||!data?.signedUrl){w&&w.close();return toast('Beleg konnte nicht geöffnet werden.')}
  if(w)w.location.href=data.signedUrl;else location.href=data.signedUrl;
}
async function deleteDoc(id){
  const d=docs.find(x=>x.id===id);if(!d)return;
  const {error}=await sb.from(T_DOC).delete().eq('id',id);if(error)return toast(dbErr(error));
  docs=docs.filter(x=>x.id!==id);await sb.storage.from(BUCKET).remove([d.path]);toast('Beleg gelöscht');showRcpt(d.transfer_id);
}
async function rcptLink(tid,code){
  const t=xferById(tid);if(!t)return;
  const it=findCode(code);if(navigator.vibrate)navigator.vibrate(60);
  if(!it){if($('#camov').classList.contains('on'))closeCam();rcptNew(tid,code);return}
  if(xitems.some(x=>x.transfer_id===tid&&x.item_id===it.id))return toast('„'+it.name+'“ ist schon zugebucht.');
  const {error}=await sb.from(T_TI).insert({transfer_id:tid,item_id:it.id});
  if(error)return toast(xErr(error));
  xitems.push({transfer_id:tid,item_id:it.id,added_at:new Date().toISOString()});toast('✓ '+it.name+' zugebucht');
  showRcpt(tid);
}
function rcptNew(tid,code,tpl,cat){
  const t=xferById(tid);rcptCtx=tid;if(!tpl&&cat===undefined&&catOk)return newItem(code||'',tid);editForm(null,code||'',tpl,cat||null);
  if(!tpl&&t?.to_place&&placeById(t.to_place)){const el=ppEl('f');if(el)ppSet(el,t.to_place)}
  if(!tpl&&t?.supplier&&$('#f-maker')&&!$('#f-maker').value)$('#f-maker').placeholder=t.supplier;
}
async function rcptAfterSave(it){
  const tid=rcptCtx;rcptCtx=null;
  const {error}=await sb.from(T_TI).insert({transfer_id:tid,item_id:it.id});
  if(error)toast(xErr(error));else xitems.push({transfer_id:tid,item_id:it.id,added_at:new Date().toISOString()});
  showRcpt(tid);
}
async function rcptAction(act,id){
  const t=xferById(id);if(!t)return;
  if(act==='rcptsave'){const v=readRcpt();const {error}=await sb.from(T_TR).update(v).eq('id',id);if(error)return toast(xErr(error));Object.assign(t,v);toast('Gespeichert');showRcpt(id);renderOut()}
  else if(act==='rcptdel'){const b=document.querySelector('[data-act=rcptdel]');if(!b.dataset.sure){b.dataset.sure='1';b.textContent='Wirklich löschen? (Produkte bleiben erhalten)';return}
    const paths=docs.filter(d=>d.transfer_id===id).map(d=>d.path);
    const {error}=await sb.from(T_TR).delete().eq('id',id);if(error)return toast(xErr(error));
    if(paths.length)await sb.storage.from(BUCKET).remove(paths);
    xfers=xfers.filter(x=>x.id!==id);xitems=xitems.filter(x=>x.transfer_id!==id);docs=docs.filter(d=>d.transfer_id!==id);closePanel();toast('Wareneingang gelöscht');renderOut()}
}

/* Verlauf der Ausgaben und Verleihe */
function outHistory(){
  const K={alle:'Alle',issue:'Ausgaben',loan:'Verleih'};
  const xs=xfers.filter(t=>t.kind!=='receipt'&&(histKind==='alle'||t.kind===histKind)).slice(0,150);
  return `<div class="chips" role="group" aria-label="Art">${Object.entries(K).map(([k,v])=>`<button class="chip" data-histkind="${k}" aria-pressed="${histKind===k}">${v}</button>`).join('')}</div>
  ${xs.length?xs.map(t=>{const xs0=xItemsOf(t.id),n=xs0.length,pc=xs0.some(x=>x.qty!=null)?xs0.reduce((a,x)=>a+(x.qty??1),0):0;return `<div class="row" ${rowG}><button class="nm" data-xfer="${esc(t.id)}">${t.kind==='issue'?`${esc(fromLabel(t))} → <b>${esc(t.to_place?pathText(t.to_place):'?')}</b>`:`Verliehen an <b>${esc(loanTo(t))}</b>`}<span class="meta">${t.kind==='issue'?'Ausgabe':'Verleih'} ${t.no} · ${tDay(t)} · ${n} ${n===1?'Position':'Positionen'}${pc?' · '+pc+' Stück':''}${t.created_name?' · '+esc(t.created_name):''}${t.notes?' · '+esc(t.notes):''}</span></button>${t.kind==='loan'?(t.status==='active'?`<span class="pill ${overdue(t)?'p-over':'p-lent'}">${overdue(t)?'überfällig':'verliehen'}</span>`:'<span class="pill p-ok">zurück</span>'):t.status==='active'?'<span class="pill p-new">unterwegs</span>':xItemsOf(t.id).every(x=>x.outcome==='cancelled')?'<span class="cnt">zurückgenommen</span>':'<span class="cnt">angekommen</span>'}</div>`}).join(''):'<div class="empty">Noch keine Einträge.</div>'}`;
}
function showXfer(id){
  const t=xferById(id);if(!t)return;if(t.kind==='receipt')return showRcpt(id);openId=null;
  const loan=t.kind==='loan',xs=xItemsOf(id);
  openPanel(`<div class="ph"><h3>${loan?'Verleih':'Ausgabe'} ${t.no}</h3><button class="btn sm" data-act="close">Schließen</button></div><div class="pb">
  <div class="facts">${(loan?[['Verliehen an',loanTo(t)],['Seit',tDay(t)],['Rückgabe bis',t.due?fmt(t.due):''],['Status',t.status==='active'?(overdue(t)?'Rückgabe überfällig':'verliehen'):'zurück am '+fmt(ds(new Date(t.done_at||t.created_at)))]]:[['Von',t.from_place?pathText(t.from_place):''],['An',t.to_place?pathText(t.to_place):''],['Datum',tDay(t)],['Status',t.status==='active'?'unterwegs, bestätigen: '+receiverText(t):'abgeschlossen'+(t.done_at?' am '+fmt(ds(new Date(t.done_at))):'')]]).concat([['Von wem',t.created_name],['Notiz',t.notes]]).map(([k,v])=>`<div><span>${k}</span><b>${esc(v||'–')}</b></div>`).join('')}</div>
  <div class="acts"><button class="btn" data-act="printx" data-id="${esc(id)}">${loan?'Leihschein':'Ausgabeschein'} drucken</button>${loan&&t.status==='active'&&xs.filter(x=>!x.back_at).length>1?`<button class="btn pri need2" data-retall="${esc(id)}">Alle zurückbuchen</button>`:''}${!loan&&t.status==='active'&&canReceive(t)&&xs.filter(x=>!x.back_at).length>1?`<button class="btn pri" data-rcvall="${esc(id)}">Alle angekommen</button>`:''}${!loan&&t.status==='active'&&lvl()>=3?`<button class="btn" data-icancel="${esc(id)}">Offene zurücknehmen</button>`:''}</div>
  <h3 class="h3s">Produkte (${xs.length})</h3>
  ${xs.map(x=>{const i=items.find(y=>y.id===x.item_id);return `<div class="row" ${rowG}>${i?`<button class="nm" data-open="${esc(i.id)}">${esc(i.name)}<span class="meta">${esc(x.qty!=null?x.qty+' Stück':i.serial)} · vorher: ${esc(x.from_text||'ohne Ort')}</span></button>`:'<span class="meta">gelöschtes Produkt</span>'}${loan?(x.back_at?`<span class="meta">zurück ${fmt(ds(new Date(x.back_at)))}</span>`:i?`<button class="btn sm need2" data-ret="${esc(id)}" data-item="${esc(i.id)}">Zurück</button>`:'<span></span>'):x.back_at?`<span class="meta">${x.outcome==='cancelled'?'zurückgenommen':'angekommen'} ${fmt(ds(new Date(x.back_at)))}${x.back_name?' · '+esc(x.back_name):''}</span>`:i&&canReceive(t)?`<button class="btn sm" data-rcv="${esc(id)}" data-item="${esc(i.id)}">Angekommen</button>`:'<span class="meta">unterwegs</span>'}</div>`}).join('')}
  </div>`);
}
function printXfer(t){
  if(!t)return toast('Noch nicht geladen, bitte gleich nochmal.');
  const loan=t.kind==='loan',its=xItemsOf(t.id).map(x=>({x,i:items.find(y=>y.id===x.item_id)})).filter(o=>o.i);
  printSheet(`<div class="doc"><h1>${loan?'Leihschein':'Ausgabeschein'} Nr. ${t.no}</h1>
  <table class="kv">${loan?`<tr><th>Verliehen an</th><td>${esc(loanTo(t))}</td></tr><tr><th>Rückgabe bis</th><td>${t.due?fmt(t.due):'–'}</td></tr>`:`<tr><th>Von</th><td>${esc(t.from_place?pathText(t.from_place):'–')}</td></tr><tr><th>An</th><td>${esc(t.to_place?pathText(t.to_place):'–')}</td></tr>`}<tr><th>Datum</th><td>${tDay(t)}</td></tr><tr><th>${loan?'Verliehen':'Ausgegeben'} von</th><td>${esc(t.created_name||'')}</td></tr>${t.notes?`<tr><th>Notiz</th><td>${esc(t.notes)}</td></tr>`:''}</table>
  <table class="grid"><thead><tr><th>#</th><th>Bezeichnung</th><th>Hersteller / Modell</th><th>Seriennummer</th><th>Menge</th><th>Nächste Prüfung</th><th>${loan?'Zurück am':'Angekommen'}</th></tr></thead><tbody>${its.map(({x,i},n)=>{const s=status(i);return `<tr><td>${n+1}</td><td>${esc(i.name)}</td><td>${esc([i.maker,i.model].filter(Boolean).join(' '))}</td><td>${esc(i.serial)}</td><td>${x.qty!=null?x.qty:1}</td><td>${s.due?fmt(s.due):esc(s.t)}</td><td>${x.back_at?(x.outcome==='cancelled'?'zurückgenommen':fmt(ds(new Date(x.back_at)))):''}</td></tr>`}).join('')}</tbody></table>
  <p>${loan?'Die Ausrüstung wurde vollständig und in ordnungsgemäßem Zustand übergeben. Sie ist pfleglich zu behandeln und bis zum genannten Datum zurückzugeben. Mängel, Beschädigungen und Verlust sind sofort zu melden.':(t.status==='active'?'Die Produkte werden am Ziel gebucht, sobald der Empfang bestätigt ist.':'Die oben aufgeführten Produkte sind am genannten Standort gebucht.')}</p>
  <div class="sig"><div><span></span>Ort, Datum</div><div><span></span>Unterschrift Ausgabe</div><div><span></span>Unterschrift ${loan?'Entleiher/in':'Empfang'}</div></div></div>`);
}

/* ---------- Ausgabeschein erstellen: von wem, an wen (jeder Platz A1–D30, K1–K20 jedes Standorts), wann, welche Produkte;
   als PDF (herunterladen oder teilen), Drucken, Excel (CSV), Word und E-Mail-Text ---------- */
let docSt=null,docQ='';
function docNew(o={}){docSt={no:o.no||'',kind:o.kind||'issue',from:o.from||'',fromName:o.fromName||myName()||'',to:o.to||'',toName:o.toName||'',day:o.day||ds(today()),note:o.note||'',ids:[...(o.ids||[])],qty:{...(o.qty||{})}};docQ='';docForm()}
function docFromXfer(t){if(!t)return toast('Noch nicht geladen, bitte gleich nochmal.');
  const xs=xItemsOf(t.id).filter(x=>items.some(i=>i.id===x.item_id)),qty={};xs.forEach(x=>{if(x.qty!=null)qty[x.item_id]=x.qty});
  docNew({no:t.no,kind:t.kind,from:t.from_place||'',fromName:t.created_name||'',to:t.kind==='loan'?(t.to_place||''):(t.to_place||''),toName:t.kind==='loan'?loanTo(t):'',day:tDay0(t),note:t.notes||'',ids:xs.map(x=>x.item_id),qty})}
const tDay0=t=>{const d=t.day||t.created_at;return d?ds(new Date(d)):ds(today())};
function docSync(){if(!docSt||!$('#docf'))return;docSt.from=$('#ds-from').value;docSt.to=$('#ds-to').value;docSt.fromName=$('#ds-fromname').value;docSt.toName=$('#ds-toname').value;docSt.day=$('#ds-day').value||ds(today());docSt.note=$('#ds-note').value;docSt.no=$('#ds-no').value;
  document.querySelectorAll('[data-dsq]').forEach(x=>{const n=parseInt(x.value,10);if(n>0)docSt.qty[x.dataset.dsq]=n})}
function docTitle(){return docSt.kind==='loan'?'Leihschein':'Ausgabeschein'}
function docCands(){const chosen=new Set(docSt.ids),q=low(docQ.trim());
  let list=items.filter(i=>!chosen.has(i.id)&&!i.retired);
  if(q)list=list.filter(i=>low([i.name,i.maker,i.model,i.serial,i.tag,i.category,whereText(i)].join(' ')).includes(q));
  else if(docSt.from){const S=subtree(docSt.from);list=list.filter(i=>{const h=homeOf(i);return h&&S.has(h)})}
  else list=[];
  return list.sort(catSort).slice(0,60)}
function docItemRow(i,on){const bulk=isBulk(i);return `<label class="dsrow${on?' on':''}"><input type="checkbox" data-dsi="${esc(i.id)}" ${on?'checked':''}><span class="nmimg">${symHtml(itImg(i),'ithumb')}<span><b>${esc(i.name)}</b><span class="meta">${esc([i.maker,sn(i)].filter(Boolean).join(' · '))} · ${esc(whereText(i)||'ohne Ort')}</span></span></span>${on&&bulk?`<input type="number" min="1" step="1" inputmode="numeric" class="dsqty" data-dsq="${esc(i.id)}" value="${docSt.qty[i.id]||1}" aria-label="Stück">`:''}</label>`}
function docListHtml(){const sel=docSt.ids.map(id=>items.find(i=>i.id===id)).filter(Boolean),c=docCands();
  return `<h3 class="h3s">Ausgewählte Produkte (${sel.length})</h3>${sel.length?sel.map(i=>docItemRow(i,true)).join(''):'<p class="meta">Noch keine Produkte gewählt.</p>'}
  <h3 class="h3s" style="margin-top:14px">Produkte hinzufügen</h3><input type="search" id="ds-q" value="${esc(docQ)}" placeholder="Suchen: Name, Seriennummer, Ort …" aria-label="Produkte suchen" autocomplete="off">
  <p class="meta" style="margin:6px 0">${docQ.trim()?c.length+' Treffer':docSt.from?'Produkte bei „'+esc(pathText(docSt.from))+'“':'Bei „Von“ einen Ort wählen oder oben suchen.'}</p>
  ${c.length?`<button type="button" class="btn sm" data-act="dsall">Alle ${c.length} hinzufügen</button>`:''}${c.map(i=>docItemRow(i,false)).join('')}`}
function docForm(){const d=docSt;
  openPanel(`<div class="ph"><h3>${docTitle()} erstellen</h3><button class="btn sm" data-act="close">Schließen</button></div><div class="pb" id="docf">
  <div class="seg" role="group" aria-label="Art"><button type="button" data-dskind="issue" aria-pressed="${d.kind!=='loan'}">Ausgabeschein</button><button type="button" data-dskind="loan" aria-pressed="${d.kind==='loan'}">Leihschein</button></div>
  <div class="dsgrid">
   <fieldset class="loc"><legend>Wer übergibt (von)</legend>${placePick('ds-from',d.from,{empty:'– kein Ort / Platz –',all:true})}<label class="l">Name (optional)<input id="ds-fromname" value="${esc(d.fromName)}" autocomplete="off" placeholder="z. B. Max Huber"></label></fieldset>
   <fieldset class="loc"><legend>Wer bekommt (an)</legend>${placePick('ds-to',d.to,{empty:'– kein Ort / Platz –',all:true})}<label class="l">Name (optional)<input id="ds-toname" value="${esc(d.toName)}" autocomplete="off" placeholder="z. B. A12 oder Name"></label></fieldset>
  </div>
  <small class="hint">Bei „von“ und „an“ ist jeder Standort und jeder Platz wählbar, z. B. HQ › Beamte › 1. Modul › A12 oder Wien › Beamte › Kost › K3.</small>
  <div class="dsgrid"><label class="l">Übergabe am<input type="date" id="ds-day" value="${esc(d.day)}"></label><label class="l">Nummer (optional)<input id="ds-no" value="${esc(d.no)}" autocomplete="off"></label></div>
  <label class="l">Notiz (optional)<input id="ds-note" value="${esc(d.note)}" autocomplete="off" placeholder="z. B. für Übung, Nachschub"></label>
  <div id="dslist">${docListHtml()}</div>
  <h3 class="h3s" style="margin-top:16px">Erstellen als</h3>
  <div class="acts dsacts"><button type="button" class="btn pri" data-dsout="share">PDF teilen / senden</button><button type="button" class="btn" data-dsout="pdf">PDF herunterladen</button><button type="button" class="btn" data-dsout="print">Drucken</button><button type="button" class="btn" data-dsout="csv">Excel (CSV)</button><button type="button" class="btn" data-dsout="doc">Word</button><button type="button" class="btn" data-dsout="mail">E-Mail-Text</button></div>
  </div>`);
}
function docRefresh(){docSync();const y=window.scrollY,b=$('#dslist');if(!b)return;const pos=$('#panel').scrollTop;b.innerHTML=docListHtml();fillThumbs(b);$('#panel').scrollTop=pos}
function docData(){docSync();const d=docSt,its=d.ids.map(id=>items.find(i=>i.id===id)).filter(Boolean);
  const who=(pl,nm)=>[nm,pl?pathText(pl):''].filter(Boolean).join(' · ')||'–';
  return {title:docTitle()+(d.no?' Nr. '+d.no:''),from:who(d.from,d.fromName),to:who(d.to,d.toName),day:fmt(d.day),note:d.note,
    rows:its.map((i,n)=>{const s=status(i);return [String(n+1),i.name,[i.maker,i.model].filter(Boolean).join(' '),i.serial||i.tag||'',String(isBulk(i)?(d.qty[i.id]||1):1),s.due?fmt(s.due):s.t]}),
    head:['#','Bezeichnung','Hersteller / Typ','Seriennummer','Menge','Nächste Prüfung'],
    text:d.kind==='loan'?'Die Ausrüstung wurde vollständig und in ordnungsgemäßem Zustand übergeben. Sie ist pfleglich zu behandeln und zurückzugeben. Mängel, Beschädigungen und Verlust sind sofort zu melden.':'Die oben aufgeführten Produkte wurden vollständig und in ordnungsgemäßem Zustand übergeben.',
    file:(docTitle()+(d.no?'-'+d.no:'')+'-'+d.day).replace(/[^\wÄÖÜäöüß-]+/g,'_')}}
function docHtml(D){return `<div class="doc"><h1>${esc(D.title)}</h1><table class="kv"><tr><th>Von</th><td>${esc(D.from)}</td></tr><tr><th>An</th><td>${esc(D.to)}</td></tr><tr><th>Übergabe am</th><td>${esc(D.day)}</td></tr>${D.note?`<tr><th>Notiz</th><td>${esc(D.note)}</td></tr>`:''}</table>
  <table class="grid"><thead><tr>${D.head.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${D.rows.map(r=>`<tr>${r.map(c=>`<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>
  <p>${esc(D.text)}</p><div class="sig"><div><span></span>Ort, Datum</div><div><span></span>Unterschrift Übergabe</div><div><span></span>Unterschrift Empfang</div></div></div>`}
const pdfTxt=t=>String(t??'').replace(/›/g,'>').replace(/→/g,'->').replace(/[–—]/g,'-').replace(/[„“”]/g,'"').replace(/[‚‘’]/g,"'").replace(/…/g,'...').replace(/[^\x00-\xff]/g,'');
async function docPdf(D){await loadScript('vendor/pdf/jspdf.umd.min.js');const J=window.jspdf?.jsPDF;if(!J)throw new Error('PDF-Modul nicht geladen');
  const doc=new J({unit:'mm',format:'a4'}),W=210,M=14;let y=18;
  doc.setFont('helvetica','bold');doc.setFontSize(18);doc.text(pdfTxt(D.title),M,y);y+=4;doc.setDrawColor(40);doc.setLineWidth(.6);doc.line(M,y,W-M,y);y+=8;
  doc.setFontSize(10.5);
  for(const [k,v] of [['Von',D.from],['An',D.to],['Übergabe am',D.day]].concat(D.note?[['Notiz',D.note]]:[])){doc.setFont('helvetica','bold');doc.text(pdfTxt(k),M,y);doc.setFont('helvetica','normal');const L=doc.splitTextToSize(pdfTxt(v),W-2*M-32);doc.text(L,M+32,y);y+=L.length*5+1.5}
  y+=4;const cw=[8,52,38,40,14,30],x0=[M];cw.forEach((w,i)=>x0.push(x0[i]+w));
  const headRow=()=>{doc.setFillColor(235,238,243);doc.rect(M,y-4.5,W-2*M,7,'F');doc.setFont('helvetica','bold');doc.setFontSize(9);D.head.forEach((h,i)=>doc.text(pdfTxt(h),x0[i]+1.5,y));y+=6;doc.setFont('helvetica','normal')};
  headRow();
  for(const r of D.rows){const cells=r.map((c,i)=>doc.splitTextToSize(pdfTxt(c),cw[i]-3)),h=Math.max(...cells.map(c=>c.length))*4.2+2;
    if(y+h>270){doc.addPage();y=18;headRow()}
    cells.forEach((c,i)=>doc.text(c,x0[i]+1.5,y));y+=h-2;doc.setDrawColor(210);doc.setLineWidth(.2);doc.line(M,y-2.5,W-M,y-2.5);y+=2}
  if(!D.rows.length){doc.text('Keine Produkte gewählt.',M+1.5,y);y+=6}
  y+=4;doc.setFontSize(9.5);const L=doc.splitTextToSize(pdfTxt(D.text),W-2*M);if(y+L.length*4.5+30>285){doc.addPage();y=20}doc.text(L,M,y);y+=L.length*4.5+22;
  doc.setDrawColor(60);doc.setLineWidth(.3);const sw=(W-2*M-16)/3;['Ort, Datum','Unterschrift Übergabe','Unterschrift Empfang'].forEach((t,i)=>{const x=M+i*(sw+8);doc.line(x,y,x+sw,y);doc.setFontSize(8.5);doc.text(pdfTxt(t),x,y+4.5)});
  doc.setFontSize(7.5);doc.setTextColor(120);doc.text(pdfTxt('Prüfbuch PSA · erstellt am '+fmt(ds(today()))),M,290);
  return doc.output('blob')}
function dlBlob(blob,name){const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=name;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(u);a.remove()},4000)}
async function docOut(kind){const D=docData();if(!D.rows.length&&kind!=='print'&&!confirm('Es sind keine Produkte gewählt. Trotzdem erstellen?'))return;
  try{
    if(kind==='print')return printSheet(docHtml(D));
    if(kind==='pdf'||kind==='share'){toast('PDF wird erstellt …');const b=await docPdf(D),name=D.file+'.pdf';
      if(kind==='share'){const f=new File([b],name,{type:'application/pdf'});if(navigator.canShare&&navigator.canShare({files:[f]})){try{await navigator.share({files:[f],title:D.title,text:D.title+' · '+D.day})}catch(e){if(e.name!=='AbortError')throw e}return}toast('Teilen geht auf diesem Gerät nicht, PDF wird heruntergeladen.')}
      return dlBlob(b,name)}
    if(kind==='csv'){const q=v=>'"'+String(v??'').replace(/"/g,'""')+'"',L=[[D.title],['Von',D.from],['An',D.to],['Übergabe am',D.day],['Notiz',D.note||''],[],D.head,...D.rows];return dlBlob(new Blob(['﻿'+L.map(r=>r.map(q).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'}),D.file+'.csv')}
    if(kind==='doc'){const css='body{font-family:Arial,sans-serif;font-size:11pt}h1{font-size:18pt;border-bottom:2px solid #333}table{border-collapse:collapse;width:100%;margin:10px 0}th,td{border:1px solid #999;padding:4px 6px;text-align:left;vertical-align:top}.kv th{width:30%;background:#f0f0f0}.grid th{background:#e8ebf0}.sig{margin-top:50px}.sig div{display:inline-block;width:30%;margin-right:3%;border-top:1px solid #333;padding-top:4px;font-size:9pt}.sig span{display:none}';
      return dlBlob(new Blob(['﻿<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>'+esc(D.title)+'</title><style>'+css+'</style></head><body>'+docHtml(D)+'</body></html>'],{type:'application/msword'}),D.file+'.doc')}
    if(kind==='mail'){const body=[D.title,'','Von: '+D.from,'An: '+D.to,'Übergabe am: '+D.day,D.note?'Notiz: '+D.note:'','',...D.rows.map(r=>r[0]+'. '+r[1]+(r[2]?' ('+r[2]+')':'')+(r[3]?' · SN '+r[3]:'')+(r[4]!=='1'?' · '+r[4]+' Stück':''))].filter((x,i)=>x!==''||i===1||i===6).join('\n');
      location.href='mailto:?subject='+encodeURIComponent(D.title+' · '+D.day)+'&body='+encodeURIComponent(body);return}
  }catch(e){toast('Konnte nicht erstellt werden: '+(e.message||e))}}
document.addEventListener('click',e=>{const t=e.target.closest('[data-dsout],[data-dskind],[data-act="dsall"]');if(!t||!docSt||!$('#docf'))return;
  if(t.dataset.dsout)return docOut(t.dataset.dsout);
  if(t.dataset.dskind){docSync();docSt.kind=t.dataset.dskind;document.querySelectorAll('[data-dskind]').forEach(b=>b.setAttribute('aria-pressed',b===t));$('#panel .ph h3').textContent=docTitle()+' erstellen';return}
  if(t.dataset.act==='dsall'){e.stopPropagation();docSync();docCands().forEach(i=>docSt.ids.push(i.id));docRefresh()}},true);
document.addEventListener('change',e=>{const t=e.target;if(!docSt||!$('#docf')||!$('#docf').contains(t))return;
  if(t.dataset.dsi){docSync();const id=t.dataset.dsi;if(t.checked){if(!docSt.ids.includes(id))docSt.ids.push(id)}else docSt.ids=docSt.ids.filter(x=>x!==id);docRefresh()}
  else if(t.id==='ds-from'){docSync();if(!docQ.trim())docRefresh()}
  else docSync()});
document.addEventListener('input',e=>{if(e.target.id==='ds-q'&&docSt){docQ=e.target.value;const pos=e.target.selectionStart;docRefresh();const q=$('#ds-q');if(q){q.focus();try{q.setSelectionRange(pos,pos)}catch(x){}}}});
/* Unterwegs: Empfang bestätigen */
function outTransit(){
  const ai=activeIssues().sort((a,b)=>(canReceive(b)-canReceive(a))||a.no-b.no),mine=toConfirm().length;
  return `${unsortedNote()}<p class="sub">Ausgegebene Produkte, deren Empfang am Ziel noch nicht bestätigt ist. Erst mit der Bestätigung sind sie dort gebucht.</p>
  ${mine?`<form class="inrow" id="rcvscan" style="max-width:560px;margin-bottom:18px"><input id="rcvsc" placeholder="Angekommenes Produkt scannen oder Code tippen" autocomplete="off" aria-label="Code"><button class="btn sm y">Bestätigen</button><button type="button" class="btn sm" data-act="rcvcam">Kamera</button></form>`:''}
  ${ai.length?ai.map(transitCard).join(''):'<div class="empty">Zurzeit ist nichts unterwegs.</div>'}`;
}
function transitCard(t){
  const xs=xItemsOf(t.id),open=xs.filter(x=>!x.back_at),done=xs.filter(x=>x.back_at),can=canReceive(t),adm=lvl()>=3;
  return `<div class="xcard${can?' mine':''}"><div class="xh"><div><b>${esc(fromLabel(t))} → ${esc(t.to_place?pathText(t.to_place):'?')}</b> ${can?'<span class="pill p-new">Deine Bestätigung</span>':''}<span class="meta">Ausgabe ${t.no} · seit ${tDay(t)}${t.created_name?' · von '+esc(t.created_name):''}${t.notes?' · '+esc(t.notes):''}</span><span class="meta">Bestätigen: ${esc(receiverText(t))}</span></div>
  <div class="acts"><button class="btn sm" data-act="printx" data-id="${esc(t.id)}">Ausgabeschein</button>${can&&open.length>1?`<button class="btn sm pri" data-rcvall="${esc(t.id)}">Alle ${open.length} angekommen</button>`:''}${adm&&open.length?`<button class="btn sm" data-icancel="${esc(t.id)}">${open.length>1?'Rest zurücknehmen':'Zurücknehmen'}</button>`:''}</div></div>
  ${open.map(x=>{const i=items.find(y=>y.id===x.item_id);return i?`<div class="row" ${rowG}><button class="nm" data-open="${esc(i.id)}">${esc(i.name)}<span class="meta">${esc(sn(i))}</span></button>${can?`<button class="btn sm" data-rcv="${esc(t.id)}" data-item="${esc(i.id)}">Angekommen</button>`:'<span class="meta">unterwegs</span>'}</div>`:''}).join('')}
  ${done.length?`<p class="meta" style="margin:8px 0 0">Schon erledigt: ${done.map(x=>esc((items.find(y=>y.id===x.item_id)?.name||'gelöschtes Produkt')+(x.outcome==='cancelled'?' (zurückgenommen)':''))).join(', ')}</p>`:''}</div>`;
}
async function doReceive(tid,ids){
  const {data,error}=await sb.rpc('pb_issue_receive',{t:tid,ids:ids||null});
  if(error){toast(xErr(error));return false}
  const t=xferById(tid);toast((data===1?'1 Produkt':data+' Produkte')+' angekommen und in '+(t?.to_place?pathText(t.to_place):'Ziel')+' gebucht'+(t?.to_place&&kids(t.to_place).length?'. Jetzt einräumen (direkt dort oder in einen Unterordner).':''));await loadAll();return true;
}
async function doCancelIssue(tid,ids){
  const {data,error}=await sb.rpc('pb_issue_cancel',{t:tid,ids:ids||null});
  if(error){toast(xErr(error));return false}
  toast((data===1?'1 Produkt':data+' Produkte')+' zurückgenommen, wieder am alten Ort');await loadAll();return true;
}
function rcvScan(code){
  const it=findCode(code,i=>isTransit(i)&&canReceive(loanOf(i)));if(navigator.vibrate)navigator.vibrate(60);
  if(!it)return toast('Unbekannter Code: '+parseCode(code).serial);
  const t=isTransit(it)?loanOf(it):null;
  if(!t)return toast('„'+it.name+'“ ist nicht unterwegs.');
  if(!canReceive(t))return toast('„'+it.name+'“ geht nach '+pathText(t.to_place)+'. Bestätigen dürfen dort: '+receiverText(t));
  doReceive(t.id,[it.id]);
}
/* Einräumen: angekommene Produkte am Standort auf Unterorte verteilen */
function arrivedAt(i){return arrival(i)?.to??null}
function arrival(i){let best=null;for(const x of xitems){if(x.item_id!==i.id||x.outcome!=='received'||!x.back_at)continue;const t=xferById(x.transfer_id);if(!t||t.kind!=='issue')continue;if(!best||x.back_at>best.x.back_at)best={x,t}}return best?{to:best.t.to_place,at:best.x.back_at}:null}
const isUnsorted=i=>{if(!i||i.retired||i.transferId||!i.placeId||i.personId||!kids(i.placeId).length)return false;const a=arrival(i);return !!a&&a.to===i.placeId&&!(i.sortedAt&&new Date(i.sortedAt)>=new Date(a.at))};
const canPutAway=i=>(lvl()>=3&&placeAllowed(i.placeId))||(lvl()>=2&&canReceive({to_place:i.placeId}));
const unsortedItems=()=>items.filter(isUnsorted);
function putOptions(id){return `<option value="${esc(id)}" selected>${esc(placeById(id)?.name||'hier')} (direkt hier)</option>`+subOptions(id,1)}
function subOptions(id,d0=0){const out=[];const walk=(pid,d)=>kids(pid).forEach(p=>{out.push(`<option value="${esc(p.id)}">${'\u00a0\u00a0\u00a0'.repeat(d)}${esc(p.name)}</option>`);walk(p.id,d+1)});walk(id,d0);return out.join('')}
function unsortedNote(){
  const by={};unsortedItems().filter(canPutAway).forEach(i=>(by[i.placeId]=by[i.placeId]||[]).push(i));
  return Object.entries(by).map(([pid,arr])=>`<div class="note"><b>${arr.length===1?'1 Produkt':arr.length+' Produkte'} in ${esc(pathText(pid))} angekommen, noch einzuräumen.</b><button class="btn sm pri" data-place="${esc(pid)}">Einräumen</button></div>`).join('');
}
function putBox(it){
  if(!isUnsorted(it))return '';
  if(!canPutAway(it))return `<p class="meta">In ${esc(pathText(it.placeId))} angekommen, noch nicht eingeräumt.</p>`;
  return `<div class="note putbox"><b>In ${esc(pathText(it.placeId))} angekommen – wohin genau?</b><span class="inrow"><select id="put1" aria-label="Lagerort">${putOptions(it.placeId)}</select><button class="btn sm pri" data-act="putone" data-id="${esc(it.id)}">Einräumen</button></span></div>`;
}
function putPlaceBox(id){
  const arr=unsortedItems().filter(i=>i.placeId===id).sort((a,b)=>a.name.localeCompare(b.name,'de'));if(!arr.length)return '';
  const can=arr.some(canPutAway);
  return `<div class="putplace"><h3 class="h3s">Angekommen, noch einzuräumen (${arr.length})</h3>
  ${can?'<p class="sub" style="margin:0 0 8px">Produkte ankreuzen und „Einräumen“: Sie bleiben dann direkt hier. Oder unten einen Unterordner wählen.</p>':`<p class="sub">Einräumen dürfen: ${esc(receiverText({to_place:id}))}</p>`}
  ${arr.map(i=>`<label class="row putrow" style="grid-template-columns:auto minmax(0,1fr)">${can&&canPutAway(i)?`<input type="checkbox" class="putchk" value="${esc(i.id)}" checked>`:'<span></span>'}<span><b>${esc(i.name)}</b> <span class="meta">${esc(sn(i))}</span></span></label>`).join('')}
  ${can?`<span class="inrow" style="margin-top:10px"><select id="putto" aria-label="Lagerort">${putOptions(id)}</select><button class="btn sm pri" data-act="putaway" data-id="${esc(id)}">Einräumen</button></span>`:''}</div>`;
}
async function doPutAway(ids,target,back){
  if(!ids.length)return toast('Bitte Produkte ankreuzen.');if(!target)return toast('Bitte einen Lagerort wählen.');
  const {data,error}=await sb.rpc('pb_put_away',{ids,target});
  if(error){if(/sorted_at/.test(error.message||''))return toast('Noch nicht eingerichtet: bitte einraeumen.sql in Supabase ausführen.');if(/pb_put_away/.test(error.message||'')&&/not find|does not exist|schema cache/i.test(error.message||''))return toast('Noch nicht eingerichtet: bitte mengen-standorte.sql in Supabase erneut ausführen.');return toast(xErr(error))}
  if(!data&&ids.every(id=>items.find(i=>i.id===id)?.placeId===target))return toast('Direkt hier einräumen geht erst nach einem Schritt in Supabase: bitte einraeumen.sql ausführen.');
  toast((data===1?'1 Produkt':data+' Produkte')+' eingeräumt in '+pathText(target));await loadAll();if(back)back();
}
/* Zuständige je Standort (im Ort-Panel) */
function staffBox(id){
  const own=staff.filter(s=>s.place_id===id),inh=staffChain(id).filter(s=>s.place_id!==id),adm=lvl()>=3;
  if(!staffOk)return '';
  const cand=team.filter(m=>['owner','admin','issuer','editor'].includes(m.role)&&!own.some(s=>s.user_id===m.user_id)).sort((a,b)=>(a.name||a.email).localeCompare(b.name||b.email,'de'));
  return `<h3 class="h3s">Zuständig für den Empfang</h3>
  ${own.length?own.map(s=>`<div class="row" ${rowG}><span>${esc(s.name||'?')}</span>${adm?`<button class="btn sm" data-staffrm="${esc(s.user_id)}" data-place="${esc(id)}">Entfernen</button>`:'<span></span>'}</div>`).join(''):''}
  ${inh.length?`<p class="meta">Über übergeordneten Ort: ${esc([...new Set(inh.map(s=>s.name))].join(', '))}</p>`:''}
  ${!own.length&&!inh.length?'<p class="meta">Niemand eingetragen: Lieferungen hierher darf jede Person mit Schreibrecht bestätigen.</p>':''}
  ${adm&&cand.length?`<span class="inrow" style="margin-top:8px"><select id="staffsel" aria-label="Person"><option value="">– Person wählen –</option>${cand.map(m=>`<option value="${esc(m.user_id)}">${esc(m.name||m.email)} (${esc(ROLE_T[m.role])})</option>`).join('')}</select><button class="btn sm" data-act="staffadd" data-id="${esc(id)}">Hinzufügen</button></span>`:''}`;
}
function itemXferBox(it){
  const t=loanOf(it),rs=receiptsOf(it.id);let h='';
  if(isTransit(it)&&t)h+=`<div class="note lentnote"><b>${esc(lentText(it))}</b><span class="meta">Ausgabe ${t.no} · seit ${tDay(t)} · wird dort gebucht, sobald der Empfang bestätigt ist · bestätigen: ${esc(receiverText(t))}</span><span class="acts">${canReceive(t)?`<button class="btn sm pri" data-rcv="${esc(t.id)}" data-item="${esc(it.id)}">Angekommen</button>`:''}${lvl()>=3?`<button class="btn sm" data-icancel="${esc(t.id)}" data-item="${esc(it.id)}">Zurücknehmen</button>`:''}<button class="btn sm" data-xfer="${esc(t.id)}">Ausgabe ansehen</button></span></div>`;
  else if(it.transferId)h+=`<div class="note lentnote"><b>${esc(lentText(it))}</b><span class="meta">${t?'Verleih '+t.no+' · seit '+tDay(t)+(t.due?' · Rückgabe bis '+fmt(t.due):'')+(overdue(t)?' · überfällig':''):''}</span>${t?`<span class="acts"><button class="btn sm pri need2" data-ret="${esc(t.id)}" data-item="${esc(it.id)}">Zurückbuchen</button><button class="btn sm" data-xfer="${esc(t.id)}">Verleih ansehen</button></span>`:''}</div>`;
  if(rs.length)h+=`<p class="meta" style="margin:10px 0 0">Wareneingang: ${rs.map(r=>`<button class="linkbtn" data-rcpt="${esc(r.id)}">${esc([r.supplier,r.ref_no].filter(Boolean).join(' · ')||'WE '+r.no)} (${fmt(r.day)})</button>`).join(', ')}</p>`;
  return h;
}
function renderOut(){
  const box=$('#out');if(!box||!user)return;
  const tab=curOut();
  const al=activeLoans(),od=al.filter(overdue).length,nl=lentItems().length,nt=transitItems().length,mc=toConfirm().length;
  $('#outtabs').innerHTML=[['korb','Ausgeben / Zurücknehmen',3],['unterwegs','Unterwegs'+(nt?' · '+nt:''),1],['verliehen','Verliehen'+(nl?' · '+nl:''),1],['eingang','Wareneingang',1],['verlauf','Verlauf',1]].filter(x=>lvl()>=x[2]).map(([k,t])=>`<button class="chip" data-outtab="${k}" aria-pressed="${tab===k}">${esc(t)}${k==='verliehen'&&od?` <span class="badge">${od} überfällig</span>`:''}${k==='unterwegs'&&mc?` <span class="badge">${mc} zu bestätigen</span>`:''}</button>`).join('');
  if(!xferOk){box.innerHTML=`<div class="note">Ausgabe, Verleih und Wareneingang sind noch nicht eingerichtet. Bitte einmal <code>supabase/ausgabe-verleih.sql</code> im Supabase SQL Editor ausführen.</div>`;return}
  box.innerHTML=`<div class="acts" style="margin:0 0 12px"><button class="btn" data-act="docnew">📄 Ausgabeschein erstellen</button></div>`+(tab==='korb'?outBasket():tab==='unterwegs'?outTransit():tab==='verliehen'?outLoans():tab==='eingang'?outReceipts():outHistory());
}

/* ---------- Komplette Sicherung (ZIP mit allen Daten und Dateien) ---------- */
let lastBackup=null, backupBusy=false;
const BK_TABLES=['pb_items','pb_inspections','pb_photos','pb_places','pb_people','pb_moves','pb_settings','pb_roles','pb_transfers','pb_transfer_items','pb_docs','pb_place_staff','pb_user_places'];
const bkAge=()=>lastBackup?.at?Math.floor((Date.now()-new Date(lastBackup.at))/864e5):null;
function backupNote(){
  if(lvl()<4||!loaded||!items.length)return '';const a=bkAge();
  if(a!==null&&a<30)return '';
  return `<div class="note"><b>${a===null?'Noch keine Sicherung heruntergeladen.':'Letzte Sicherung vor '+a+' Tagen.'}</b><button class="btn sm pri" data-act="gobackup">Jetzt sichern</button></div>`;
}
function backupView(){
  if(lvl()<4)return '<p class="sub">Die komplette Sicherung kann nur der Gesamtadmin herunterladen.</p>';
  const a=bkAge();
  return `<p class="sub">Lädt alles in eine ZIP-Datei: alle Produkte, Prüfungen, Orte, Personen, Verlauf, Ausgaben und Verleih, Wareneingänge, Rechte sowie alle Fotos, Symbolbilder und Lieferscheine. Dazu eine Excel-Liste (CSV) des Bestands.</p>
  <p class="sub">Die Datei am besten auf dem PC oder in einem Cloud-Ordner aufheben, z. B. einmal im Monat und am Jahresende. Wiederherstellen: Datei an den Betreuer der App geben.</p>
  <div class="note${a!==null&&a<30?' ok':''}"><b>${lastBackup?.at?'Letzte Sicherung: '+fmt(ds(new Date(lastBackup.at)))+(lastBackup.by?' von '+esc(lastBackup.by):'')+(a?' (vor '+a+' Tag'+(a===1?'':'en')+')':' (heute)'):'Noch keine Sicherung heruntergeladen.'}</b></div>
  <div class="acts"><button class="btn pri" data-act="backup" ${backupBusy?'disabled':''}>Komplette Sicherung herunterladen</button></div>
  <p class="meta" id="bkstat" style="margin-top:12px"></p>`;
}
const CRC=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0}return t})();
function crc32(b){let c=0xFFFFFFFF;for(let i=0;i<b.length;i++)c=CRC[(c^b[i])&255]^(c>>>8);return (c^0xFFFFFFFF)>>>0}
function makeZip(files){ // ohne Kompression (Fotos sind schon komprimiert)
  const enc=new TextEncoder(),parts=[],cd=[];let off=0,cdSize=0;
  const d=new Date(),tm=(d.getHours()<<11)|(d.getMinutes()<<5)|(d.getSeconds()>>1),dt=((d.getFullYear()-1980)<<9)|((d.getMonth()+1)<<5)|d.getDate();
  for(const f of files){
    const nm=enc.encode(f.name),data=f.data,c=crc32(data),sz=data.length;
    const h=new DataView(new ArrayBuffer(30));h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint16(6,0x0800,true);h.setUint16(10,tm,true);h.setUint16(12,dt,true);h.setUint32(14,c,true);h.setUint32(18,sz,true);h.setUint32(22,sz,true);h.setUint16(26,nm.length,true);
    parts.push(h.buffer,nm,data);
    const e=new DataView(new ArrayBuffer(46));e.setUint32(0,0x02014b50,true);e.setUint16(4,20,true);e.setUint16(6,20,true);e.setUint16(8,0x0800,true);e.setUint16(12,tm,true);e.setUint16(14,dt,true);e.setUint32(16,c,true);e.setUint32(20,sz,true);e.setUint32(24,sz,true);e.setUint16(28,nm.length,true);e.setUint32(42,off,true);
    cd.push(e.buffer,nm);cdSize+=46+nm.length;off+=30+nm.length+sz;
  }
  const end=new DataView(new ArrayBuffer(22));end.setUint32(0,0x06054b50,true);end.setUint16(8,files.length,true);end.setUint16(10,files.length,true);end.setUint32(12,cdSize,true);end.setUint32(16,off,true);
  return new Blob([...parts,...cd,end.buffer],{type:'application/zip'});
}
// Supabase liefert je Abfrage höchstens 1000 Zeilen: alles seitenweise laden (mk() baut die Abfrage, gleichbleibend sortiert)
async function allRows(mk,N=1000){const out=[];for(let from=0;;from+=N){const {data,error}=await mk().range(from,from+N-1);if(error)return {data:null,error};out.push(...(data||[]));if(!data||data.length<N)return {data:out,error:null}}}
async function fetchAllRows(table){
  const out=[],N=1000;
  for(let from=0;;from+=N){const {data,error}=await sb.from(table).select('*').range(from,from+N-1);if(error)throw error;out.push(...data);if(data.length<N)return out}
}
function csvText(list){
  const H=['Bezeichnung','Hersteller','Modell','Kategorie','Seriennummer','Etikett','Menge','Charge','Ort','Person','Erstnutzung','Herstelldatum','Lebensdauer (Jahre)','Lebensdauer bis','Letzte Prüfung','Ergebnis','Prüfer','Nächste Prüfung','Status','Gebrauchsanleitung'];
  const q=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
  const rows=list.map(i=>{const s=status(i),l=last(i);return [i.name,i.maker,i.model,i.category,i.serial,i.tag,isBulk(i)?i.qty:1,i.batch,i.personId?'':pathText(i.placeId),personName(i.personId),i.firstUse,i.made,lifeStr(i.life),i.expiry,l?.date||'',l?RES[l.result]:'',l?.by||'',s.due?ds(s.due):'',s.t,i.manual].map(q).join(';')});
  return '\ufeff'+[H.join(';'),...rows].join('\r\n');
}
async function doBackup(btn){
  if(backupBusy)return;backupBusy=true;btn.disabled=true;
  const st=t=>{const e=$('#bkstat');if(e)e.textContent=t};
  const enc=new TextEncoder(),files=[],counts={},missing=[];let failed=0;
  try{
    for(const t of BK_TABLES){
      st('Lade Daten: '+t.replace('pb_','')+' …');
      try{const rows=await fetchAllRows(t);counts[t]=rows.length;files.push({name:'daten/'+t+'.json',data:enc.encode(JSON.stringify(rows,null,1))})}
      catch(e){if(/does not exist|schema cache|42P01|PGRST205/i.test((e.message||'')+(e.code||'')))missing.push(t);else throw e}
    }
    const paths=new Set();
    const ph=files.find(f=>f.name==='daten/pb_photos.json'),dc=files.find(f=>f.name==='daten/pb_docs.json'),it=files.find(f=>f.name==='daten/pb_items.json');
    const dec=f=>f?JSON.parse(new TextDecoder().decode(f.data)):[];
    dec(ph).forEach(r=>r.path&&paths.add(r.path));dec(dc).forEach(r=>r.path&&paths.add(r.path));
    dec(it).forEach(r=>{if((r.image_url||'').startsWith('sb:'))paths.add(r.image_url.slice(3))});
    const list=[...paths];let done=0;
    const worker=async()=>{while(list.length){const path=list.shift();
      const {data,error}=await sb.storage.from(BUCKET).download(path);
      if(error||!data)failed++;else files.push({name:'dateien/'+path,data:new Uint8Array(await data.arrayBuffer())});
      st('Lade Fotos und Belege: '+(++done)+' von '+paths.size+' …')}};
    await Promise.all([worker(),worker(),worker(),worker()]);
    files.push({name:'bestand.csv',data:enc.encode(csvText(items))});
    const when=new Date();
    files.unshift({name:'LIESMICH.txt',data:enc.encode(['Prüfbuch PSA – komplette Sicherung','Erstellt: '+when.toLocaleString('de-DE')+' von '+myName(),'',
      'Inhalt:','  daten/       alle Tabellen als JSON ('+Object.entries(counts).map(([k,v])=>k.replace('pb_','')+': '+v).join(', ')+')',
      '  dateien/     Fotos, Symbolbilder und Lieferscheine ('+(paths.size-failed)+' Dateien)','  bestand.csv  Bestandsliste zum Öffnen in Excel','',
      failed?'Achtung: '+failed+' Datei(en) konnten nicht geladen werden.':'',missing.length?'Nicht eingerichtet (übersprungen): '+missing.join(', '):'',
      'Wiederherstellen: Diese Datei an den Betreuer der App geben. Die JSON-Dateien lassen sich in Supabase wieder einspielen.'].filter((x,i,a)=>x!==''||a[i-1]!=='').join('\r\n'))});
    st('ZIP-Datei wird erstellt …');
    const blob=makeZip(files),a=document.createElement('a');
    a.href=URL.createObjectURL(blob);a.download='pruefbuch-sicherung-'+ds(when)+'.zip';document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},2000);
    lastBackup={at:when.toISOString(),by:myName(),files:paths.size-failed,size:blob.size};
    const {error}=await sb.from(T_SET).upsert({key:'last_backup',value:lastBackup});
    st('Fertig: '+(blob.size/1048576).toFixed(1).replace('.',',')+' MB, '+Object.values(counts).reduce((a,b)=>a+b,0)+' Datensätze, '+(paths.size-failed)+' Dateien.'+(failed?' '+failed+' Datei(en) fehlen.':'')+(error?' (Datum der Sicherung konnte nicht gespeichert werden.)':''));
    toast('Sicherung heruntergeladen');
  }catch(e){st('Sicherung fehlgeschlagen: '+dbErr(e));toast('Sicherung fehlgeschlagen')}
  finally{backupBusy=false;btn.disabled=false;renderOverview()}
}

/* ---------- Toast ---------- */
let toastT;
function toast(msg,undo){$('#tmsg').textContent=msg;const b=$('#tbtn');b.hidden=!undo;b.onclick=()=>{undo();$('#toast').classList.remove('on')};$('#toast').classList.add('on');clearTimeout(toastT);toastT=setTimeout(()=>$('#toast').classList.remove('on'),undo?7000:4000)}
function dbErr(e){
  if(!e)return 'Unbekannter Fehler.';
  if(/pb_items_tag_stock/.test(e.message||''))return 'Diesen Mengenartikel gibt es an diesem Ort schon. Bitte dort zubuchen oder über Umlagern buchen.';
  if(e.code==='23505'&&/pb_places/.test(e.message||''))return 'Einen Ordner mit diesem Namen gibt es dort schon.';
  if(e.code==='23505')return 'Dieser Etikett-Code ist bereits vergeben.';
  if(/Stück da|Mengenartikel|Bestand bitte|anderer Standort|deiner Standorte/.test(e.message||''))return e.message;
  if(/Nur Admins|Nur der (Haupt|Gesamt)admin/.test(e.message||''))return e.message;
  if(e.code==='42501'||/JWT|permission|row-level security/i.test(e.message||''))return 'Dafür fehlen dir die Rechte. Bei Bedarf den Gesamtadmin fragen.';
  if(/fetch|network/i.test(e.message||''))return 'Keine Verbindung. Änderung nicht gespeichert.';
  return 'Speichern fehlgeschlagen: '+(e.message||e.code);
}

/* ---------- Datenbank ---------- */
async function loadAll(){
  await loadRole();applyLevel();
  if(lvl()<1){showWait();return}
  $('#wait').hidden=true;$('#app').hidden=false;$('#nav').hidden=false;
  const q=[allRows(()=>sb.from(T_ITEMS).select('*,'+T_INSP+'(*)').order('name').order('id')),loadPhotos(),allRows(()=>sb.from(T_PL).select('*').order('id')),allRows(()=>sb.from(T_PE).select('*').order('id')),sb.from(T_SET).select('*'),loadXfers(),allRows(()=>sb.from(T_UP).select('*').order('user_id').order('place_id'))];
  q.push(isAdm()?sb.from('pb_invites').select('*').order('created_at',{ascending:false}):Promise.resolve({error:true}));
  q.push(sb.from('pb_catalog').select('*').order('name'),sb.from('pb_sets').select('*'));
  if(lvl()>=3)q.push(sb.from(T_ROLES).select('*'));
  const [{data,error},,pl,pe,st,,up,inv,cat,sts,tm]=await Promise.all(q);
  catOk=!cat.error;catalog=cat.error?[]:(cat.data||[]);setOk=!sts.error;sets=sts.error?[]:(sts.data||[]);
  invOk=!inv.error;invites=inv.error?[]:(inv.data||[]);
  upOk=!up.error;userPlaces=up.error?[]:(up.data||[]);
  if(error){toast('Laden fehlgeschlagen: '+dbErr(error));return}
  catColOk=data.length?'catalog_id' in data[0]:catOk;setColOk=data.length?'set_id' in data[0]:setOk;
  if(data.length){lfOk='life_from' in data[0];lifeOk='made' in data[0];imgOk='image_url' in data[0];qtyOk='qty' in data[0]}
  items=data.map(fromRow);places=pl.data||[];people=pe.data||[];team=tm?.data||[];
  const lv=(st.data||[]).find(x=>x.key==='levels');if(lv&&Array.isArray(lv.value))levels=lv.value;
  lastBackup=(st.data||[]).find(x=>x.key==='last_backup')?.value||null;
  {const po=(st.data||[]).find(x=>x.key==='place_order')?.value;placeOrder=Array.isArray(po)?po:null}
  {const sy=+(st.data||[]).find(x=>x.key==='max_storage_years')?.value;if(sy>0&&sy<=30)storeY=sy}
  {const cv=(st.data||[]).find(x=>x.key==='categories')?.value;CATS=abc(Array.isArray(cv)&&cv.length?cv.filter(x=>typeof x==='string'&&x.trim()):CATS0)}
  {const tp=(st.data||[]).find(x=>x.key==='site_template')?.value;if(Array.isArray(tp))siteTpl=tp.filter(x=>typeof x==='string'&&x.trim())}
  {const hv=(st.data||[]).find(x=>x.key==='hide_other_places')?.value;hideSet=hv&&typeof hv==='object'&&!Array.isArray(hv)?{hide:hv.hide===true,u:hv.u&&typeof hv.u==='object'?{...hv.u}:{}}:{hide:hv===true,u:{}};hideOthers=hideFor(user.id)}
  const first=!loaded;loaded=true;if(first)route(location.hash.slice(1));render();
  if(invMode==='neu'&&actMoves)loadActivity(true); // Aktivitäten aktuell halten
  // Hauptadmin: fehlende Ordner der festen Struktur (Beamte, Kost K1–K10 …) automatisch ergänzen
  if(role==='owner'&&!autoBuilt&&places.some(x=>!x.parent_id&&fixedTop(x)&&structMissing(x)))buildAllStructures();
  if(pendingCode){const c=pendingCode;pendingCode=null;try{sessionStorage.removeItem('pb.teil')}catch(e){}doScan(c);const it=findCode(c);if(it)showItem(it.id)}
  if(pendingPlace){const o=pendingPlace;pendingPlace=null;try{sessionStorage.removeItem('pb.ort')}catch(e){}if(placeById(o)){if(scanMode==='find')showPlace(o);else doScan(placeLink(o))}}
}
let reloadT;
function scheduleReload(){clearTimeout(reloadT);reloadT=setTimeout(loadAll,300)}
async function saveItem(it){
  const i=items.findIndex(x=>x.id===it.id),isNew=i<0;if(!it.createdAt){it.createdAt=isNew?new Date().toISOString():items[i].createdAt;it.createdBy=isNew?user?.id||null:items[i].createdBy}if(isNew)items.push(it);else items[i]=it;render();
  // bestehende Produkte nur aktualisieren: „Schreiben“ darf ändern, aber nicht anlegen
  const send=row=>isNew?sb.from(T_ITEMS).insert(row):sb.from(T_ITEMS).update((({id,...r})=>r)(row)).eq('id',it.id);
  let row=stripCS(toRow(it));if(!lifeOk)LIFE_COLS.forEach(c=>delete row[c]);if(!lfOk)delete row.life_from;if(!imgOk)delete row.image_url;
  if(!qtyOk||(!isNew&&!it._qtyEdit))delete row.qty;delete it._qtyEdit;
  let {error}=await send(row);
  if(error&&imgOk&&(error.message||'').includes('image_url')){imgOk=false;delete row.image_url;({error}=await send(row));if(!error)toast('Gespeichert, aber ohne Symbolbild: symbolbild.sql in Supabase ausführen.')}
  if(error&&lfOk&&(error.message||'').includes('life_from')){lfOk=false;delete row.life_from;({error}=await send(row))}
  if(error&&lifeOk&&LIFE_COLS.some(c=>(error.message||'').includes(c))){lifeOk=false;LIFE_COLS.forEach(c=>delete row[c]);({error}=await send(row));if(!error)toast('Gespeichert, aber ohne Herstelldatum/Lebensdauer/Anleitung: lebensdauer.sql in Supabase ausführen.')}
  if(error){toast(xErr(error));loadAll();return false}
  return true;
}
const placeOk0=id=>!limited()||!id?true:placeAllowed(id);
async function addInspection(it,rec){
  const i=items.findIndex(x=>x.id===it.id);if(i>=0)items[i]={...items[i],inspections:[...(items[i].inspections||[]),rec]};render();
  const {error}=await sb.from(T_INSP).insert(inspRow(rec,it.id));
  if(error){toast(dbErr(error));loadAll();return false}
  return true;
}
function delAskView(id){
  const it=items.find(i=>i.id===id);if(!it)return;const np=itemPhotos(id).length,ni=(it.inspections||[]).length;
  openPanel(`<div class="ph"><h3>Produkt löschen</h3><button class="btn sm" data-open="${esc(id)}">Abbrechen</button></div><div class="pb">
  <p><b>„${esc(it.name)}“</b> ${esc(sn(it))} · ${esc(whereText(it)||'ohne Ort')}</p>
  <p>Das Produkt wird mit allem, was dazugehört, gelöscht: ${ni===1?'1 Prüfung':ni+' Prüfungen'}, ${np===1?'1 Foto':np+' Fotos'} und der Verlauf.${it.transferId?' Es wird auch aus dem laufenden Verleih bzw. der Ausgabe entfernt.':''}</p>
  <p class="hint">Tipp: Wenn das Produkt nur nicht mehr verwendet wird, lieber „Ausmustern“. Dann bleibt die Prüfhistorie für Nachweise erhalten.</p>
  <div class="acts" style="margin-top:16px"><button class="btn danger" data-del="${esc(id)}" data-sure="1">Ja, endgültig löschen</button><button class="btn" data-open="${esc(id)}">Abbrechen</button></div></div>`);
}
// gelöschte Produkte auch aus Korb, „Zuletzt gescannt“, Inventur und Auswahl entfernen
function forgetItems(ids){const S=new Set(ids);
  ids.forEach(id=>sel.delete(id));recent=recent.filter(r=>!S.has(r.id));
  if(basket.ids.some(id=>S.has(id))){basket.ids=basket.ids.filter(id=>!S.has(id));saveBasket()}
  if(inv&&(inv.found||[]).concat(inv.extra||[]).some(id=>S.has(id))){inv.found=inv.found.filter(id=>!S.has(id));inv.extra=inv.extra.filter(id=>!S.has(id));saveInv()}
  xitems=xitems.filter(x=>!S.has(x.item_id));if(openId&&S.has(openId))closePanel()}
async function removeMany(ids){
  ids=ids.filter(id=>items.some(i=>i.id===id));if(!ids.length)return;
  if(!confirm((ids.length===1?'1 Produkt':ids.length+' Produkte')+' endgültig löschen?\n\nPrüfungen, Fotos und Verlauf werden mitgelöscht. Das lässt sich nicht rückgängig machen.'))return;
  const ph=photos.filter(p=>ids.includes(p.item_id));
  const {error}=await sb.from(T_ITEMS).delete().in('id',ids);
  if(error){toast(dbErr(error));return loadAll()}
  await loadAll();const left=new Set(items.map(i=>i.id)),gone=new Set(ids.filter(id=>!left.has(id)));forgetItems([...gone]);
  if(ph.length){const rm=ph.filter(p=>gone.has(p.item_id)).map(p=>p.path);if(rm.length)sb.storage.from(BUCKET).remove(rm)}
  toast((gone.size===1?'1 Produkt':gone.size+' Produkte')+' gelöscht'+(gone.size<ids.length?'. '+(ids.length-gone.size)+' durftest du nicht löschen (anderer Standort).':''));
  await loadAll();
}
async function removeItem(id){
  const it=items.find(i=>i.id===id);if(!it)return;
  const ph=itemPhotos(id);
  items=items.filter(i=>i.id!==id);photos=photos.filter(p=>p.item_id!==id);sel.delete(id);render();closePanel();
  const {data,error}=await sb.from(T_ITEMS).delete().eq('id',id).select('id');
  if(error){toast(dbErr(error));loadAll();return}
  if(Array.isArray(data)&&!data.length){toast('Nicht gelöscht: Dafür fehlen dir die Rechte (anderer Standort).');loadAll();return}
  forgetItems([id]);renderRecent();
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
  let upd,loc;
  if(field==='place'){upd={place_id:v||null,person_id:null};loc={placeId:v||null,personId:null}}
  else if(field==='person'){const p=v?await ensurePerson(v):null;if(p===false)return;upd={person_id:p?p.id:null};loc={personId:p?p.id:null}}
  else{const col={batch:'batch',expiry:'expiry',interval:'interval_months'}[field];upd={[col]:field==='expiry'?(v||null):v};loc={[field]:v}}
  if(field==='place'||field==='person'){const bl=ids.filter(id=>isBulk(items.find(i=>i.id===id)));
    if(bl.length){if(field==='person'){toast('Mengenartikel können nicht einer Person zugewiesen werden.');ids=ids.filter(id=>!bl.includes(id))}
      else{for(const id of bl){const it=items.find(i=>i.id===id);if(it.placeId===v)continue;const {error}=await sb.rpc('pb_bulk_move',{item:id,n:it.qty,at:v});if(error){toast(xErr(error));loadAll();return}}ids=ids.filter(id=>!bl.includes(id));if(!ids.length){toast(bl.length+' Mengenartikel umgelagert');loadAll();return}}}}
  items=items.map(i=>ids.includes(i.id)?{...i,...loc}:i);render();
  const {error}=await sb.from(T_ITEMS).update(upd).in('id',ids);
  if(error){toast(dbErr(error));loadAll()}else toast(ids.length+' Produkte aktualisiert');
}

function bulkField(){const f=$('#bf').value,w=$('#bvwrap');
  w.innerHTML=f==='place'?ppHtml('b',''):f==='person'?'<span class="sugw"><input id="bv" aria-label="Person" placeholder="Name der Person" data-sug="person" autocomplete="off"></span>':`<input id="bv" aria-label="Neuer Wert" placeholder="${f==='expiry'?'TT.MM.JJJJ':f==='interval'?'Monate':'Neuer Wert'}" autocomplete="off">`}
/* ---------- Routing & Render ---------- */
const VIEWS=['uebersicht','inventar','scannen','ausgabe','verwaltung'];
function route(v){v=VIEWS.includes(v)?v:'uebersicht';if(v==='verwaltung'&&lvl()<3){if(!loaded){VIEWS.forEach(x=>$('#v-'+x).hidden=x!=='uebersicht');return}v='uebersicht'}if(location.hash!=='#'+v)history.replaceState(null,'','#'+v);
  VIEWS.forEach(x=>$('#v-'+x).hidden=x!==v);document.querySelectorAll('nav a').forEach(a=>a.setAttribute('aria-current',a.dataset.v===v?'page':'false'));if(v==='ausgabe'&&loaded)renderOut();}
function render(){
  if(!user)return;
  renderOverview();renderInventory();renderRecent();renderAdmin();renderMode();
  {const o=$('#out'),a=document.activeElement;if(!(o&&o.contains(a)&&a.matches('input,select,textarea')&&a.id!=='outsc'&&a.id!=='retsc'))renderOut()}
  $('#mode').textContent=loaded?`${items.length} Produkte · angemeldet als ${user.email} · Rechte: ${ROLE_T[role]||role}${limited()?' · Standorte: '+myPlacesText():''}`:'Daten werden geladen …';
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
document.addEventListener('input',e=>{if(e.target.id==='setq'){const q=low(e.target.value.trim());document.querySelectorAll('#setcand .setc').forEach(l=>l.hidden=!!q&&!low(l.textContent).includes(q));document.querySelectorAll('#setcand details.pcat').forEach(d=>{const any=[...d.querySelectorAll('.setc')].some(l=>!l.hidden);d.hidden=!any;if(q){d.dataset.auto='1';d.open=any}});return}if(e.target.id==='catq'||e.target.id==='catq2'){catFilter(e.target.value,e.target.parentElement);return}if(e.target.id==='treeq'){treeQ=e.target.value;$('#ptree').innerHTML=adminTree()||'<p class="sub">Kein Ordner gefunden.</p>'}});
{const us=$('#uiSel');if(us){us.value=isNeu()?'neu':'alt';us.addEventListener('change',()=>{if(us.value==='neu')document.documentElement.dataset.ui='neu';else delete document.documentElement.dataset.ui;try{localStorage.setItem('pb.ui2',us.value)}catch(e){}render();toast('Anordnung: '+us.selectedOptions[0].textContent)})}}
document.addEventListener('click',e=>{const m=e.target.closest('details.more');document.querySelectorAll('details.more[open]').forEach(d=>{if(d!==m||e.target.closest('.menu'))d.open=false})});
{const ls=$('#layoutSel');if(ls){ls.value=document.documentElement.dataset.layout||'signal';ls.addEventListener('change',()=>{const v=ls.value;if(v!=='signal')document.documentElement.dataset.layout=v;else delete document.documentElement.dataset.layout;try{localStorage.setItem('pb.lay2',v)}catch(e){}toast('Aussehen: '+ls.selectedOptions[0].textContent)})}}
function showAuth(){$('#boot').hidden=true;$('#app').hidden=true;$('#wait').hidden=true;$('#nav').hidden=true;$('#hx').hidden=true;$('#auth').hidden=false;$('#mode').textContent=''}
let channel=null;
function showApp(){
  $('#boot').hidden=true;$('#auth').hidden=true;$('#hx').hidden=false;if(!loaded){$('#app').hidden=true;$('#nav').hidden=true}
  $('#who').textContent=user.user_metadata?.name||user.email;
  route(location.hash.slice(1));render();
  if(!loaded)loadAll();
  if(!channel){
    channel=sb.channel('pb-changes')
      .on('postgres_changes',{event:'*',schema:'public',table:T_ITEMS},scheduleReload)
      .on('postgres_changes',{event:'*',schema:'public',table:T_INSP},scheduleReload)
      .on('postgres_changes',{event:'*',schema:'public',table:T_PH},scheduleReload)
      .on('postgres_changes',{event:'*',schema:'public',table:T_PL},scheduleReload)
      .on('postgres_changes',{event:'*',schema:'public',table:T_PE},scheduleReload)
      .on('postgres_changes',{event:'*',schema:'public',table:T_SET},scheduleReload)
      .on('postgres_changes',{event:'*',schema:'public',table:T_ROLES},scheduleReload)
      .on('postgres_changes',{event:'*',schema:'public',table:T_TR},scheduleReload)
      .on('postgres_changes',{event:'*',schema:'public',table:T_TI},scheduleReload)
      .on('postgres_changes',{event:'*',schema:'public',table:T_DOC},scheduleReload)
      .on('postgres_changes',{event:'*',schema:'public',table:T_ST},scheduleReload)
      .on('postgres_changes',{event:'*',schema:'public',table:T_UP},scheduleReload)
      .on('postgres_changes',{event:'*',schema:'public',table:'pb_catalog'},scheduleReload)
      .on('postgres_changes',{event:'*',schema:'public',table:'pb_sets'},scheduleReload)
      .subscribe();
  }
}

/* ---------- Events ---------- */
document.addEventListener('click',e=>{
  const t=e.target.closest('button,[data-filter]');if(!t)return;const d=t.dataset;
  if(d.tab){setAuthMode(d.tab)}
  else if(t.id==='forgotBtn'){setAuthMode(authMode==='forgot'?'login':'forgot')}
  else if(d.open)showItem(d.open);
  else if(d.codescan)codeScan(d.codescan);
  else if(d.massscan){const it=items.find(i=>i.id===d.massscan);massScan(massTargets(it).map(i=>i.id))}
  else if(d.act==='bulkmass'){const ids=[...sel].map(id=>items.find(i=>i.id===id)).filter(i=>i&&!isBulk(i)&&!i.retired),dups=new Map();ids.forEach(i=>{const k=low((i.serial||'').trim());if(k)dups.set(k,(dups.get(k)||0)+1)});massScan(ids.filter(i=>!(i.serial||'').trim()||dups.get(low(i.serial.trim()))>1).map(i=>i.id))}
  else if(d.ctog!==undefined){invCatOpen.has(d.ctog)?invCatOpen.delete(d.ctog):invCatOpen.add(d.ctog);renderInventory()}
  else if(d.actf!==undefined){actF=d.actf;renderOrd()}
  else if(d.invmode){invMode=d.invmode;if(invMode==='neu')loadActivity(true);try{localStorage.setItem('pb.invmode',invMode)}catch(e){}if(invMode==='list')ordSel=false;renderOrd();renderInventory()}
  else if(d.ocur!==undefined)ordGo(d.ocur);
  else if(d.otog){ordTree.has(d.otog)?ordTree.delete(d.otog):ordTree.add(d.otog);renderOrd(true)}
  else if(d.act==='ordsel'){ordSel=!ordSel;if(!ordSel){sel.clear()}renderInventory()}
  else if(d.tile)tileGo(d.tile);
  else if(d.tog){if(d.tog==='__all1')places.forEach(p=>treeOpen.add(p.id));else if(d.tog==='__all0')treeOpen.clear();else if(treeOpen.has(d.tog))treeOpen.delete(d.tog);else treeOpen.add(d.tog);saveOpen();if($('#ptree'))$('#ptree').innerHTML=adminTree()||'<p class="sub">Kein Ordner gefunden.</p>';renderTree()}
  else if(d.setcol)setPlaceColor(d.id,d.setcol);
  else if(d.tree!==undefined){const v=d.tree;if(['__any','__transit','__lent','__unsorted'].includes(v)){personF=v;placeF=''}else{placeF=v;personF=''}sel.clear();renderInventory()}
  else if(d.place&&!d.staffrm)showPlace(d.place);
  else if(d.person)showPerson(d.person);
  else if(d.admtab){admTab=d.admtab;renderAdmin()}
  else if(d.smode)setScanMode(d.smode);
  else if(d.locmode){const b=$('#locbox');b.dataset.mode=d.locmode;b.querySelectorAll('[data-locmode]').forEach(x=>x.setAttribute('aria-pressed',x===t));b.querySelector('.locp').hidden=d.locmode!=='place';b.querySelector('.locq').hidden=d.locmode!=='person';if(d.locmode==='person')$('#f-person').focus()}
  else if(d.ppadd)ppAdd(t);
  else if(d.ppcancel){const el=t.closest('.pp');ppSet(el,el.dataset.cur)}
  else if(d.mvt){mv.target=d.mvt==='person'?{type:'person',id:''}:null;renderMode()}
  else if(d.mvundo!==undefined){const x=mv.done[+d.mvundo],it=items.find(i=>i.id===x?.id);if(!it||x.undone)return;moveItem(it,x.prev.personId?{type:'person',id:x.prev.personId}:{type:'place',id:x.prev.placeId}).then(r=>{if(r){x.undone=true;renderMode();toast('Rückgängig gemacht')}})}
  else if(d.invok){if(!inv.found.includes(d.invok))inv.found.push(d.invok);saveInv();renderMode()}
  else if(d.invmove){const it=items.find(i=>i.id===d.invmove);if(it)moveItem(it,{type:'place',id:inv.placeId}).then(r=>{if(r){inv.extra=inv.extra.filter(x=>x!==it.id);if(!inv.found.includes(it.id))inv.found.push(it.id);saveInv();renderMode();toast('„'+it.name+'“ hierher umgelagert')}})}
  else if(d.qty)qtyChange(d.qty);
  else if(d.take)takeView(d.take);
  else if(d.tkmode)takeMode(d.tkmode);
  else if(d.split)splitView(d.split);
  else if(d.act==='splitgo')splitGo(d.id,t);
  else if(d.bulkpick){const it=items.find(i=>i.id===d.bulkpick);if(it){if(it.placeId){lastBulkPlace=it.placeId;ls.set('pb.bulkplace',it.placeId)}scanResult(it,$('#scanres').dataset.raw||it.tag)}}
  else if(d.uprm){sb.from(T_UP).delete().eq('user_id',d.uprm).eq('place_id',d.pl).then(({error})=>{if(error)return toast(dbErr(error));userPlaces=userPlaces.filter(u=>!(u.user_id===d.uprm&&u.place_id===d.pl));toast('Standort entfernt');render()})}
  else if(d.act==='report')printReport(visible(),reportScope());
  else if(d.act==='putaway'){const ids=[...document.querySelectorAll('.putchk:checked')].map(x=>x.value);t.disabled=true;doPutAway(ids,$('#putto')?.value,()=>showPlace(d.id)).finally(()=>{t.disabled=false})}
  else if(d.act==='putone'){t.disabled=true;doPutAway([d.id],$('#put1')?.value,()=>{if($('#ov').classList.contains('on')&&openId===d.id)showItem(d.id)}).finally(()=>{t.disabled=false})}
  else if(d.act==='placeout')goBasket(itemsAt(d.id).filter(i=>!i.retired&&!i.transferId).map(i=>i.id));
  else if(d.act==='reportplace')printReport(itemsAt(d.id).filter(i=>!i.retired),pathText(d.id)+' (mit Unterorten)');
  else if(d.act==='backup')doBackup(t);
  else if(d.act==='gobackup'){admTab='sicherung';location.hash='#verwaltung';route('verwaltung');renderAdmin()}
  else if(d.act==='symsearch')symSearch();
  else if(d.act==='symclear')symSet('');
  else if(d.act==='symclose'){const b=$('#sympick');if(b){b.hidden=true;b.innerHTML=''}}
  else if(d.act==='symurl')symFromInput();
  else if(d.sympick!==undefined){symSet(d.sympick);toast('Symbolbild übernommen')}
  else if(d.symfor){editForm(items.find(i=>i.id===d.symfor));symSearch()}
  else if(d.outtab){outTab=d.outtab;lastOut=null;renderOut()}
  else if(d.rcvall){t.disabled=true;const inP=$('#ov').classList.contains('on');doReceive(d.rcvall,null).then(ok=>{if(!ok){t.disabled=false;return}if(inP)showXfer(d.rcvall)})}
  else if(d.rcv){t.disabled=true;const inP=$('#ov').classList.contains('on'),cur=openId;doReceive(d.rcv,[d.item]).then(ok=>{if(!ok){t.disabled=false;return}if(inP){if(cur)showItem(cur);else showXfer(d.rcv)}})}
  else if(d.icancel){if(!t.dataset.sure){t.dataset.sure='1';t.textContent='Wirklich zurücknehmen?';return}t.disabled=true;const inP=$('#ov').classList.contains('on'),cur=openId;doCancelIssue(d.icancel,d.item?[d.item]:null).then(ok=>{if(!ok){t.disabled=false;return}if(inP){if(cur)showItem(cur);else showXfer(d.icancel)}})}
  else if(d.act==='rcvcam')startCamera(rcvScan,true);
  else if(d.act==='gotransit'){outTab='unterwegs';closePanel();if(location.hash==='#ausgabe'){route('ausgabe');renderOut()}else location.hash='#ausgabe'}
  else if(d.act==='staffadd'){const uid=$('#staffsel').value;if(!uid)return toast('Bitte eine Person wählen.');sb.from(T_ST).insert({place_id:d.id,user_id:uid}).then(async({error})=>{if(error)return toast(dbErr(error));await loadXfers();toast('Zuständig eingetragen');showPlace(d.id)})}
  else if(d.staffrm){sb.from(T_ST).delete().eq('place_id',d.place).eq('user_id',d.staffrm).then(async({error})=>{if(error)return toast(dbErr(error));await loadXfers();toast('Entfernt');showPlace(d.place)})}
  else if(d.outmode){basket.mode=d.outmode;saveBasket();renderOut()}
  else if(d.bskrm){basket.ids=basket.ids.filter(x=>x!==d.bskrm);saveBasket();renderOut()}
  else if(d.act==='basketclear'){basket.ids=[];saveBasket();renderOut()}
  else if(d.act==='outcam')startCamera(basketScan,true);
  else if(d.act==='retcam')startCamera(retScan,true);
  else if(d.act==='doissue')doIssue(t);
  else if(d.act==='doloan')doLoan(t);
  else if(d.act==='doassign')doAssign(t);
  else if(d.act==='doback')doBack(t);
  else if(d.act==='person2place')person2place(d.id,t);
  else if(d.setnew)setForm([],d.setnew);
  else if(d.act==='setscgo')setScan($('#setsc')?.value);
  else if(d.act==='setcam')startCamera(setScan,true);
  else if(d.act==='mset'){mset.pend=null;msetForm()}
  else if(d.act==='mscgo')msetScan($('#msc')?.value);
  else if(d.act==='mscam')startCamera(msetScan,true);
  else if(d.msundo!==undefined)msetUndo(+d.msundo);
  else if(d.setadd)setForm([],d.anchor,d.setadd);
  else if(d.setout)setOut(d.setout);
  else if(d.setdel)setDissolve(d.setdel);
  else if(d.setren)setRename(d.setren);
  else if(d.act==='bulkset'){if(!setOk)return toast('Sets: bitte erst katalog-sets.sql in Supabase ausführen.');setForm([...sel])}
  else if(d.gtog!==undefined){invOpen.has(d.gtog)?invOpen.delete(d.gtog):invOpen.add(d.gtog);renderInventory()}
  else if(d.act==='pw')pwView();
  else if(d.invdel){sb.from('pb_invites').delete().eq('email',d.invdel).then(async({error})=>{if(error)return toast(dbErr(error));lastInvite=null;toast('Einladung zurückgezogen');await loadAll()})}
  else if(d.act==='assignto'){basket.mode='person';basket.person=d.id;saveBasket();outTab='korb';closePanel();location.hash='#ausgabe';route('ausgabe');renderOut();toast('Produkte scannen oder suchen, dann „zuweisen“ drücken');setTimeout(()=>$('#outsc')?.focus(),50)}
  else if(d.act==='outfindx'){outFound=[];renderOut()}
  else if(d.bskadd){basketAdd([d.bskadd]);const it=items.find(i=>i.id===d.bskadd);if(isBulk(it))basket.q[it.id]=1;outFound=outFound.filter(i=>i.id!==d.bskadd);saveBasket();renderOut();toast('✓ '+(it?.name||'Produkt')+' im Korb')}
  else if(d.retall){t.disabled=true;doReturn(d.retall,null).then(ok=>{if(ok&&$('#ov').classList.contains('on')&&!$('#editf'))showXfer(d.retall)})}
  else if(d.ret){t.disabled=true;const inPanel=$('#ov').classList.contains('on'),cur=openId;doReturn(d.ret,[d.item]).then(ok=>{if(!ok){t.disabled=false;return}if(inPanel){if(cur)showItem(cur);else showXfer(d.ret)}})}
  else if(d.act==='printx'){docFromXfer(d.id?xferById(d.id):xfers.find(x=>String(x.no)===String(d.no)))}
  else if(d.act==='docnew'){docNew()}
  else if(d.act==='bulkdoc'){const ids=[...sel].filter(id=>items.some(i=>i.id===id));const its=ids.map(id=>items.find(i=>i.id===id)),hs=[...new Set(its.map(homeOf).filter(Boolean))];docNew({ids,from:hs.length===1?hs[0]:''})}
  else if(d.xfer)showXfer(d.xfer);
  else if(d.rcpt)showRcpt(d.rcpt);
  else if(d.act==='newrcpt')newRcpt();
  else if(d.rcptnew)rcptNew(d.rcptnew);
  else if(d.rcptdup){const it=items.find(i=>i.id===d.item);if(it)rcptNew(d.rcptdup,'',it)}
  else if(d.rcptrm){sb.from(T_TI).delete().eq('transfer_id',d.rcptrm).eq('item_id',d.item).then(({error})=>{if(error)return toast(xErr(error));xitems=xitems.filter(x=>!(x.transfer_id===d.rcptrm&&x.item_id===d.item));toast('Verknüpfung entfernt (Produkt bleibt im Bestand)');showRcpt(d.rcptrm)})}
  else if(d.act==='rcptcam'){const id=d.id;startCamera(code=>rcptLink(id,code),true)}
  else if(['rcptsave','rcptdel'].includes(d.act))rcptAction(d.act,d.id);
  else if(d.doc)openDoc(d.doc);
  else if(d.docdel){if(t.dataset.sure)deleteDoc(d.docdel);else{t.dataset.sure='1';t.textContent='?';toast('Nochmal tippen zum Löschen')}}
  else if(d.histkind){histKind=d.histkind;renderOut()}
  else if(d.act==='golent'){outTab='verliehen';location.hash='#ausgabe'}
  else if(d.tobasket)goBasket([d.tobasket]);
  else if(d.act==='bulkbasket'){const ids=[...sel];sel.clear();goBasket(ids)}
  else if(d.act==='recheck'){loadAll()}
  else if(d.act==='claimowner'){sb.rpc('pb_claim_owner').then(({error})=>{if(error)toast(error.message||dbErr(error));else{toast('Du bist jetzt Gesamtadmin.');loadAll()}})}
  else if(d.act==='printallplaces'){const out=[];const walk=pid=>kids(pid).forEach(p=>{out.push(p.id);walk(p.id)});walk(null);printPlaceLabels(out)}
  else if(d.act==='printplace')printPlaceLabels([d.id]);
  else if(d.act==='printplacetree'){const out=[d.id];const walk=pid=>kids(pid).forEach(p=>{out.push(p.id);walk(p.id)});walk(d.id);printPlaceLabels(out)}
  else if(d.act==='printitem')printItemLabels([d.id]);
  else if(d.act==='printlabels')printItemLabels([...sel]);
  else if(d.act==='invhere'){if(inv.placeId!==d.id)inv={placeId:d.id,found:[],extra:[],unknown:[]};saveInv();closePanel();route('scannen');setScanMode('inv')}
  else if(d.act==='movehere'){mv.target={type:'place',id:d.id};closePanel();route('scannen');setScanMode('move')}
  else if(d.act==='movetoperson'){mv.target={type:'person',id:d.id};closePanel();route('scannen');setScanMode('move')}
  else if(d.act==='listplace'){placeF=d.id;personF='';filter='alle';query='';$('#q').value='';closePanel();route('inventar');renderInventory()}
  else if(d.act==='listperson'){personF=d.id;placeF='';filter='alle';query='';$('#q').value='';closePanel();route('inventar');renderInventory()}
  else if(d.act==='listanyperson'){personF='__any';placeF='';filter='alle';route('inventar');renderInventory()}
  else if(d.act==='listnoplace'){placeF='__none';personF='';filter='alle';route('inventar');renderInventory()}
  else if(d.act==='handover')printHandover(d.id);
  else if(['mvplace','mgplace','delplace','delplacego','renplace','dupplace','dupplacego','midplace','midplacego','subsite','addsub','mvopen','addtpl','buildstruct'].includes(d.act))placeAction(d.act,d.id);
  else if(['mgperson','delperson'].includes(d.act))personAction(d.act,d.id);
  else if(d.act==='invprint')printInv();
  else if(d.act==='invreset'){if(!t.dataset.sure){t.dataset.sure='1';t.textContent='Wirklich neu beginnen?';return}inv={placeId:inv.placeId,found:[],extra:[],unknown:[]};saveInv();renderMode()}
  else if(d.insp)inspForm(d.insp);
  else if(d.edit)editForm(items.find(i=>i.id===d.edit));
  else if(d.newcode)newItem(d.newcode);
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
  else if(d.delask)delAskView(d.delask);
  else if(d.act==='bulkdel')removeMany([...sel]);
  else if(d.act==='bulkinsp')groupInspForm('sel');
  else if(d.del){if(t.dataset.sure){removeItem(d.del)}else{t.dataset.sure='1';t.textContent='Wirklich löschen?'}}
  else if(d.chk){insp.checks[d.chk]=d.v;if(d.v==='bad'&&insp.result==='pass')insp.result='fail';drawInsp()}
  else if(d.res){insp.result=d.res;drawInsp();const w=$('#gretw');if(w)w.hidden=d.res!=='fail'}
  else if(d.ginsp)groupInspForm(d.ginsp);
  else if(d.ord){t.disabled=true;moveOrder(d.ord,+d.dir)}
  else if(d.gall!==undefined){document.querySelectorAll('.gichk').forEach(x=>x.checked=d.gall==='1');ginspCount()}
  else if(d.act==='close')closePanel();
  else if(d.act==='new'){rcptCtx=null;newItem('')}
  else if(d.catpick){const c=catById(d.catpick);if(c)startNew(c)}
  else if(d.act==='freenew')startNew(null);
  else if(d.act==='catnew'){if(!d.from)pickCtx=null;catForm(null)}
  else if(d.catedit)catForm(catById(d.catedit));
  else if(d.catdel)catDelete(d.catdel);
  else if(d.act==='camera')startCamera(null,scanMode!=='find');
  else if(d.act==='ocrscan')startOcr(t=>{$('#sc')&&($('#sc').value=t);doScan(t)},scanMode!=='find');
  else if(d.act==='ocrshot')ocrShot(t);
  else if(d.camtxt!==undefined)camHit(d.camtxt);
  else if(d.ocrpick!==undefined){const i=$('#ocrtxt');if(i){i.value=d.ocrpick;i.focus()}}
  else if(d.act==='ocrok')ocrTake($('#ocrtxt')?.value);
  else if(d.act==='ocrserial')startOcr(v=>{const i=$('#f-serial');if(i){i.value=v;i.dispatchEvent(new Event('input',{bubbles:true}))}});
  else if(d.act==='ocrsns')startOcr(v=>{const a=$('#f-sns');if(a){a.value=(a.value.trim()?a.value.replace(/\s+$/,'')+'\n':'')+v;multiUpd()}},true);
  else if(d.act==='camclose')closeCam();
  else if(d.act==='buildall')buildAllStructures(t);
  else if(d.act==='torch')toggleTorch(t);
  else if(d.act==='formscan')startCamera(fillFromCode);
  else if(d.act==='nfc')readNFC();
  else if(d.act==='logout'){sb.auth.signOut()}
  else if(d.act==='bulkclear'){sel.clear();renderInventory()}
  else if(d.act==='bulkset'){const f=$('#bf').value;let v=f==='place'?ppValue('b'):$('#bv').value.trim();
    if(f==='place'&&!v)return toast('Bitte einen Ort wählen.');
    if(f==='expiry'&&v&&!pd(v)){const m=v.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);if(!m)return toast('Datum als TT.MM.JJJJ eingeben');v=m[3]+'-'+pad(m[2])+'-'+pad(m[1])}
    if(f==='interval'){v=parseInt(v,10);if(!(v>0&&v<=60))return toast('Intervall in Monaten eingeben (1–60)')}
    bulkSet([...sel],f,v);sel.clear();bulkField()}
  else if(d.act==='csv'){const H=['Bezeichnung','Hersteller','Modell','Kategorie','Seriennummer','Etikett','Menge','Charge','Ort','Person','Erstnutzung','Herstelldatum','Lebensdauer (Jahre)','Lebensdauer bis','Letzte Prüfung','Ergebnis','Prüfer','Nächste Prüfung','Status','Gebrauchsanleitung'];
    const q=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
    const rows=visible().map(i=>{const s=status(i),l=last(i);return [i.name,i.maker,i.model,i.category,i.serial,i.tag,isBulk(i)?i.qty:1,i.batch,i.personId?'':pathText(i.placeId),personName(i.personId),i.firstUse,i.made,lifeStr(i.life),i.expiry,l?.date||'',l?RES[l.result]:'',l?.by||'',s.due?ds(s.due):'',s.t,i.manual].map(q).join(';')});
    const blob=new Blob(['﻿'+[H.join(';'),...rows].join('\r\n')],{type:'text/csv;charset=utf-8'});
    const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='pruefbuch-'+(placeF&&placeF!=='__none'?placeById(placeF)?.name+'-':personF&&personF!=='__any'?personName(personF)+'-':'')+ds(today())+'.csv';document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},500)}
});
document.addEventListener('change',e=>{const t=e.target;
  if(t.dataset.ppl!==undefined){ppChange(t);return}
  if(t.id==='mvperson'){mv.target={type:'person',id:t.value};renderMode();return}
  if(t.id==='symfile'&&t.files[0]){const f=t.files[0];t.value='';symUpload(f);return}
  if(t.id==='outat'){basket.at=t.value;saveBasket();return}
  if(t.dataset.upvis){const uid=t.dataset.upvis,nv={hide:hideSet.hide,u:{...hideSet.u}};if(t.value)nv.u[uid]=t.value;else delete nv.u[uid];t.disabled=true;sb.from(T_SET).upsert({key:'hide_other_places',value:nv}).then(({error})=>{t.disabled=false;if(error){render();return toast(dbErr(error))}hideSet=nv;hideOthers=hideFor(user.id);toast('Gespeichert');render()});return}
  if(t.dataset.act==='hideothers'){const v=!hideSet.hide,nv={hide:v,u:{...hideSet.u}};sb.from(T_SET).upsert({key:'hide_other_places',value:nv}).then(({error})=>{if(error)return toast(dbErr(error));hideSet=nv;hideOthers=hideFor(user.id);toast(v?'Andere Standorte werden für Beschränkte ausgeblendet':'Beschränkte sehen alle Standorte (nur ansehen)');render()});return}
  if(t.classList&&t.classList.contains('gichk')){ginspCount();return}
  if(t.dataset.colfree){setPlaceColor(t.dataset.colfree,t.value.toLowerCase());return}
  if(t.id==='pplace'&&t.dataset.pid){t.disabled=true;setPersonPlace(t.dataset.pid,t.value).then(ok=>{t.disabled=false;if(ok){toast(t.value?'Standort: '+pathText(t.value):'Standort entfernt');render();showPerson(t.dataset.pid)}});return}
  if(t.id==='tk-psel'){const w=$('#tk-pneww');w.hidden=t.value!=='__new';if(!w.hidden)$('#tk-pnew').focus();return}
  if(t.id==='f-isqty'){const w=$('#f-qtyw');if(w)w.hidden=!t.checked;const mw=$('#f-multiw');if(mw)mw.hidden=t.checked;if(t.checked){const q=$('#f-qty');if(q&&!q.value)q.value='0'}return}
  if(t.dataset.bq){const it=items.find(i=>i.id===t.dataset.bq);if(it){basket.q[it.id]=Math.max(1,Math.min(it.qty,parseInt(t.value,10)||1));t.value=basket.q[it.id];saveBasket()}return}
  if(t.dataset.upadd){const uid=t.dataset.upadd,pl=t.value;if(!pl)return;t.disabled=true;sb.from(T_UP).insert({user_id:uid,place_id:pl}).then(({error})=>{if(error){t.disabled=false;t.value='';return toast(dbErr(error))}userPlaces.push({user_id:uid,place_id:pl});toast('Nur noch: '+pathText(pl)+(userPlaces.filter(u=>u.user_id===uid).length>1?' (und weitere)':''));render()});return}
  if(t.id==='outpsel'){basket.person=t.value;saveBasket();renderOut();if(t.value==='__new')$('#outpnew')?.focus();return}
  if(t.id==='outpnew'){basket.pnew=t.value;saveBasket();return}
  if(t.id==='outpplace'){basket.pplace=t.value;saveBasket();return}
  if(t.dataset.updoc&&t.files.length){const id=t.dataset.updoc,files=[...t.files];t.value='';uploadDocs(files,id).then(()=>{if($('#ov').classList.contains('on'))showRcpt(id)});return}
  if(t.id==='inv-site'&&$('#inv-slot')){$('#inv-slot').innerHTML=slotOptions(t.value,'');return}
  if(t.dataset.upsite){const uid=t.dataset.upsite,v=t.value;if(v==='__multi')return;t.disabled=true;
    (async()=>{let r=await sb.from(T_UP).delete().eq('user_id',uid);if(!r.error&&v)r=await sb.from(T_UP).insert({user_id:uid,place_id:v});
      if(r.error){toast(dbErr(r.error));await loadAll();return}
      userPlaces=userPlaces.filter(u=>u.user_id!==uid);if(v)userPlaces.push({user_id:uid,place_id:v});toast(v?'Standort: '+placeById(v).name:'Standort: alle');render()})();return}
  if(t.dataset.setslot){const uid=t.dataset.setslot,v=t.value||null;sb.rpc('pb_set_slot',{target:uid,slot_id:v}).then(({error})=>{if(error){toast(/Platz|Gesamtadmin/.test(error.message||'')?error.message:/pb_set_slot|function/.test(error.message||'')?'Bitte zuerst platz.sql in Supabase ausführen.':dbErr(error));return loadAll()}const x=team.find(m=>m.user_id===uid);if(x)x.slot=v;toast(v?'Platz: '+slotName(v):'Kein Platz');render()});return}
  if(t.dataset.setrole){const uid=t.dataset.setrole,r=t.value;sb.rpc('pb_set_role',{target:uid,new_role:r}).then(({error})=>{if(error){toast(error.message||dbErr(error));loadAll()}else{const x=team.find(m=>m.user_id===uid);if(x)x.role=r;toast('Rechte geändert: '+ROLE_T[r]);if(uid===user.id)loadAll();else renderAdmin()}});return}
  if(t.dataset.sel){t.checked?sel.add(t.dataset.sel):sel.delete(t.dataset.sel);renderInventory()}
  else if(t.dataset.gsel){const g=groupList(visible(),i=>whereText(i)).find(x=>x.k===t.dataset.gsel);if(g)g.items.forEach(i=>t.checked?sel.add(i.id):sel.delete(i.id));renderInventory()}
  else if(t.id==='selall'){visible().forEach(i=>t.checked?sel.add(i.id):sel.delete(i.id));renderInventory()}
  else if(t.id==='qrfile'&&t.files[0])readPhoto(t.files[0]);
  else if(t.dataset.upitem&&t.files.length){const id=t.dataset.upitem,files=[...t.files];t.value='';uploadPhotos(files,id).then(n=>{if(n&&openId===id)showItem(id)})}
  else if(t.dataset.pend&&t.files.length){const k=t.dataset.pend;[...t.files].forEach(f=>pendFiles[k].push({file:f,url:URL.createObjectURL(f)}));t.value='';drawPend(k)}
});
document.addEventListener('ppchange',e=>{const k=e.target.dataset.pp,v=e.target.dataset.cur||null;
  if(k==='m'){mv.target=v?{type:'place',id:v}:null;renderMode()}
  else if(k==='o'){basket.target=v||'';saveBasket();renderOut()}
  else if(k==='rb'){basket.back=v||'';saveBasket()}
  else if(k==='t')takeHint();
  else if(k==='i'){if(v!==inv.placeId){inv={placeId:v,found:[],extra:[],unknown:[]};saveInv()}renderMode()}});
document.addEventListener('submit',async e=>{e.preventDefault();const f=e.target;
  if(f.id==='catf'){catSave(f);return}
  if(f.id==='setf'){setSave(f);return}
  if(f.id==='invf'){sendInvite();return}
  if(f.id==='pwf'){const a=$('#pw1').value,b=$('#pw2').value;if(a.length<8)return toast('Mindestens 8 Zeichen.');if(a!==b)return toast('Die beiden Passwörter sind verschieden.');const {error}=await sb.auth.updateUser({password:a});if(error)return toast(error.message||dbErr(error));closePanel();return toast('Passwort geändert')}
  if(f.id==='storef'){const v=parseInt($('#storein').value,10);if(!(v>0&&v<=30))return toast('Bitte 1 bis 30 Jahre eingeben.');const {error}=await sb.from(T_SET).upsert({key:'max_storage_years',value:v});if(error)return toast(dbErr(error));storeY=v;toast('Max. Lagerdauer: '+v+' Jahre');return}
  if(f.id==='tplf'){const v=[...new Set($('#tplin').value.split(/[,;\n]+/).map(x=>x.trim()).filter(Boolean))];const {error}=await sb.from(T_SET).upsert({key:'site_template',value:v});if(error)return toast(dbErr(error));siteTpl=v;toast(v.length?'Standard-Ordner: '+v.join(', '):'Keine Standard-Ordner');render();return}
  if(f.id==='addchild'&&lockKids(f.dataset.parent))return toast('In diesem festen Ordner sind keine eigenen Unterordner möglich.');
  if(f.id==='addtop'||f.id==='addchild'){const inp=f.querySelector('input'),n=inp.value.trim();if(!n)return;const before=new Set(places.map(x=>x.id)),ok=await createPlaces(n,f.dataset.parent||null);if(ok&&f.id==='addtop'&&siteTpl.length){let k=0;for(const x of places.filter(x=>!x.parent_id&&!before.has(x.id))){const r=await addTplFolders(x.id);if(r>0)k++}if(k)toast((k===1?'Standort':k+' Standorte')+' mit Standard-Ordnern angelegt: '+siteTpl.join(', '))}if(ok){inp.value='';render();if(f.id==='addchild'){showPlace(f.dataset.parent);$('#addchildname')?.focus()}else $('#addtopname')?.focus()}return}
  if(f.id==='addperson'){const inp=$('#addpersonname'),n=inp.value.trim();if(!n)return;const pl=$('#addpersonplace')?.value||null,ex=people.find(p=>low(p.name)===low(n));if(ex){if(pl&&await setPersonPlace(ex.id,pl)){inp.value='';toast('„'+ex.name+'“ gehört jetzt zu '+pathText(pl));render();return}return toast('Diese Person gibt es schon.')}const p=await ensurePerson(n,pl);if(p){inp.value='';render()}return}
  if(f.id==='renplace'){renamePlace(f.dataset.id,$('#renplacename').value);return}
  if(f.id==='renperson'){const id=f.dataset.id,n=$('#renpersonname').value.trim();if(!n)return;const {error}=await sb.from(T_PE).update({name:n}).eq('id',id);if(error)return toast(/duplicate|23505/.test((error.code||'')+(error.message||''))?'Diesen Namen gibt es schon.':dbErr(error));personById(id).name=n;toast('Umbenannt');render();showPerson(id);return}
  if(f.id==='levelsf'){const v=[...f.querySelectorAll('[data-lv]')].map(x=>x.value.trim());while(v.length&&!v[v.length-1])v.pop();const val=v.map((x,i)=>x||'Ebene '+(i+1));if(!val.length)return toast('Mindestens eine Ebene benennen.');
    const {error}=await sb.from(T_SET).upsert({key:'levels',value:val});if(error)return toast(dbErr(error));levels=val;toast('Ebenen gespeichert');render();return}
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
  if(f.id==='qtyf'){qtyChange('add');return}
  if(f.id==='takef'){takeGo(f);return}
  if(f.id==='outscan'){const v=$('#outsc').value;const it=v.trim()?basketScan(v):null;const i=$('#outsc');if(i)i.value='';const q=isBulk(it)&&document.querySelector(`[data-bq="${it.id}"]`);if(q){q.focus();q.select()}else if(i)i.focus();return}
  if(f.id==='rcvscan'){const v=$('#rcvsc').value;$('#rcvsc').value='';if(v.trim())rcvScan(v);return}
  if(f.id==='retscan'){const v=$('#retsc').value;$('#retsc').value='';if(v.trim())retScan(v);return}
  if(f.id==='rcptf'){saveRcpt(f);return}
  if(f.id==='rcptscan'){const v=$('#rcsc').value;$('#rcsc').value='';if(v.trim())await rcptLink(f.dataset.id,v);return}
  if(f.id==='quickscan'){doScan($('#qs').value);$('#qs').value=''}
  else if(f.id==='scanform'){doScan($('#sc').value);$('#sc').value='';if($('#qtyf')&&!$('#scanres').hidden)$('#qn').focus();else $('#sc').focus()}
  else if(f.id==='editf'){const g=k=>$('#f-'+k).value.trim();
    const err=t=>{const p=$('#ferr');p.hidden=false;p.textContent=t};
    const old0=items.find(i=>i.id===f.dataset.id);
    const isQ=$('#f-isqty')?$('#f-isqty').checked:isBulk(old0);
    const cnt=!isQ&&f.dataset.new==='true'&&$('#f-cnt')?parseInt($('#f-cnt').value||'1',10):1;
    if(!(cnt>=1&&cnt<=500))return err('Anzahl: 1 bis 500.');
    const sns=cnt>1?($('#f-sns').value||'').split(/\n/).map(x=>x.trim()).filter(Boolean):[];
    if(sns.length>cnt)return err(sns.length+' Seriennummern eingetragen, aber nur Anzahl '+cnt+'. Bitte die Anzahl erhöhen.');
    // gleiche Seriennummer für alle ist erlaubt (eine Serie). Liste füllt von oben, der Rest bekommt die Nummer von oben.
    const snOf=k=>k<sns.length?sns[k]:(g('serial')||(sns.length===1?sns[0]:''));
    if(!g('name')||(!isQ&&cnt===1&&!g('serial')))return err(isQ?'Bezeichnung ist ein Pflichtfeld.':'Bezeichnung und Seriennummer sind Pflichtfelder.');
    const tag=g('tag')||g('serial')||sns[0]||(isQ||cnt>1?g('model')||(cnt>1?g('name'):''):'');
    if(!tag)return err('Bitte einen Etikett-Code scannen oder eingeben (bei Mengenartikeln z. B. den Code auf dem Karton).');
    let qn=null;if(isQ){qn=$('#f-qty')?parseInt($('#f-qty').value||'0',10):old0?.qty??0;if(!(qn>=0))return err('Bestand: ganze Zahl ab 0.')}
    const iv=parseInt(g('interval'),10)||12;if(iv<1||iv>60)return err('Prüfintervall: 1 bis 60 Monate.');
    const old=items.find(i=>i.id===f.dataset.id)||{inspections:[],retired:false};
    const it={...old,id:f.dataset.id,catalogId:f.dataset.cat||old.catalogId||null};['name','maker','model','serial','batch','category','firstUse','expiry','notes'].forEach(k=>it[k]=g(k));
    if(lvl()>=3){const w=await readLoc();if(w===false)return err('Person konnte nicht angelegt werden.');it.placeId=w.placeId;it.personId=w.personId}
    if(isQ&&it.personId)return err('Mengenartikel bitte einem Lagerort zuordnen, nicht einer Person.');
    let tags=[tag];
    if(cnt>1){const ser=Array.from({length:cnt},(_,k)=>snOf(k)),own=new Set(ser.map(low));
      // eigene Seriennummern als Etikett nur, wenn alle verschieden und noch frei sind, sonst BASIS-01, -02 …
      tags=!g('tag')&&own.size===cnt&&!items.some(i=>own.has(low(i.tag)))?ser:freeTags(tag,cnt);
      if(tags.length<cnt)return err('Keine freien Etikett-Codes gefunden.')}
    else{const dup=items.find(i=>i.id!==f.dataset.id&&low(i.tag)===low(tag)&&(!isQ||!isBulk(i)||(!i.transferId&&(i.placeId||'')===(it.placeId||''))));
     // gleiche Seriennummer wie ein vorhandenes Produkt (gleiche Serie): eigenes Etikett SERIE-01 … statt Fehler
     if(dup&&!isQ&&!g('tag')&&!isBulk(dup)&&f.dataset.new==='true')tags=freeTags(tag,1);
     else if(dup)return err(isQ&&isBulk(dup)?`„${dup.name}“ gibt es an diesem Ort schon (${dup.qty} Stück). Bitte dort zubuchen.`:`Der Etikett-Code ist bereits „${dup.name}“ zugeordnet.`)}
    if(placeOk0(it.placeId)===false)return err('Du darfst nur Produkte an deinen Standorten anlegen: '+myPlacesText());
    if(qtyOk){it.qty=isQ?qn:null;it._qtyEdit=!old0||(old0.qty??null)!==it.qty}
    it.tag=tags[0];it.interval=iv;if(!it.category)it.category='Sonstiges';
    it.made=parseMon(g('made'));if(it.made===null)return err('Produktionsdatum: Monat und Jahr, z. B. 03/2024.');it.life=parseLife(g('life'));it.lifeFrom=$('#f-lfrom')?.value==='use'?'use':'made';if(Number.isNaN(it.life))return err('Lebensdauer: Anzahl Jahre (1–50) oder „unbegrenzt“ eingeben.');
    let mu=g('manual');if(mu&&!/^https?:\/\//i.test(mu))mu='https://'+mu;if(mu&&!safeUrl(mu))return err('Link zur Gebrauchsanleitung ist ungültig.');it.manual=mu;it.image=($('#f-image')?.value||'').trim();
    SUG.forEach(k=>{const v=(it[k]||'').toLowerCase();if(!v)return;const m=sugVals(k).find(x=>x.toLowerCase()===v);if(m)it[k]=m});
    const btn=f.querySelector('.btn.pri');btn.disabled=true;
    if(cnt>1){const list=tags.map((x,k)=>({...it,id:k?uuid():it.id,tag:x,serial:snOf(k),inspections:[]}));
      const ok=await insertItems(list);btn.disabled=false;if(!ok)return;
      toast(cnt+' einzelne Produkte angelegt');const files=pendFiles.edit.map(x=>x.file);if(files.length)for(const x of list)await uploadPhotos(files,x.id);clearPend('edit');
      if(rcptCtx){const tid=rcptCtx;rcptCtx=null;const rows=list.map(x=>({transfer_id:tid,item_id:x.id}));const {error}=await sb.from(T_TI).insert(rows);
        if(error)toast(xErr(error));else xitems.push(...rows.map(r=>({...r,added_at:new Date().toISOString()})));showRcpt(tid)}
      else if(it.placeId&&placeById(it.placeId))showPlace(it.placeId);else showItem(it.id);
      return}
    const ok=await saveItem(it);
    if(ok){toast(!lifeOk&&(it.made||it.life!=null||it.manual)?'Gespeichert, aber ohne Herstelldatum, Lebensdauer und Anleitung: dafür lebensdauer.sql in Supabase ausführen.':f.dataset.new==='true'?'Ausrüstung angelegt':'Gespeichert');const files=pendFiles.edit.map(x=>x.file);if(files.length)await uploadPhotos(files,it.id);clearPend('edit');if(rcptCtx&&f.dataset.new==='true')await rcptAfterSave(it);else showItem(it.id)}
    btn.disabled=false;}
  else if(f.id==='phform'){const id=f.dataset.id,cap=$('#ph-cap').value.trim();const p=photos.find(x=>x.id===id);if(!p)return;p.caption=cap;
    const {error}=await sb.from(T_PH).update({caption:cap}).eq('id',id);toast(error?dbErr(error):'Bemerkung gespeichert');if(openId)showItem(openId);return}
  else if(f.id==='ginspf'){await groupInspSave(f)}
  else if(f.id==='inspf'){const it=items.find(i=>i.id===insp.id);if(!it)return;
    const by=$('#i-by').value.trim();if(!by){$('#i-by').focus();return toast('Bitte sachkundige Person angeben')}
    ls.set('pb.by',by);
    const rec={id:uuid(),date:$('#i-date').value||ds(today()),by,result:insp.result,notes:$('#i-notes').value.trim(),checks:insp.checks};
    const btn=f.querySelector('.btn.pri');btn.disabled=true;
    const ok=await addInspection(it,rec);
    if(ok&&rec.result==='fail'&&$('#gret')?.checked&&lvl()>=3){const {error:e2}=await sb.from(T_ITEMS).update({retired:true}).eq('id',it.id);if(e2)toast(dbErr(e2));else{const k=items.findIndex(x=>x.id===it.id);if(k>=0)items[k]={...items[k],retired:true};render()}}
    if(ok){toast('Prüfung gespeichert: '+RES[rec.result]+(rec.result==='fail'&&$('#gret')?.checked?', ausgeschieden':''));const files=pendFiles.insp.map(x=>x.file);if(files.length)await uploadPhotos(files,it.id,rec.id);clearPend('insp');showItem(it.id)}
    btn.disabled=false;}
});
$('#q').addEventListener('input',e=>{query=e.target.value;renderInventory()});
document.addEventListener('input',e=>{const t=e.target;
  if(t.id==='ordq'){ordQ=t.value;renderOrd(true);return}
  if(t.id==='ordiq'){ordIQ=t.value;renderOrd(true);return}
  if(t.id==='ordst'){ordSt=t.value;renderOrd(true);return}
  if(t.id==='tk-n')takeHint();
  else if(t.id==='f-person')syncPPlace();
  else if(t.id==='f-cnt'||t.id==='f-sns')multiUpd();
  else if(['outwho','outdue','outnote'].includes(t.id)){basket[t.id.slice(3)]=t.value;saveBasket()}
  else if(t.dataset.bq){const n=parseInt(t.value,10);if(n>0){basket.q[t.dataset.bq]=n;saveBasket()}}
  else if(t.id==='rq'){rcptQ=t.value;const pos=t.selectionStart;renderOut();const n=$('#rq');if(n){n.focus();try{n.setSelectionRange(pos,pos)}catch(_){}}}});
$('#ov').addEventListener('click',e=>{if(e.target.id==='ov')closePanel()});
document.addEventListener('keydown',e=>{if(e.key!=='Escape')return;if($('#phov').classList.contains('on'))closePhoto();else if($('#camov').classList.contains('on'))closeCam();else if($('#ov').classList.contains('on'))closePanel()});
document.addEventListener('focusin',e=>{const t=e.target;if(t.dataset&&t.dataset.sug)showSug(t);else if(!t.closest||!t.closest('.sug'))hideSug()});
document.addEventListener('input',e=>{if(e.target.dataset.sug)showSug(e.target)});
document.addEventListener('keydown',e=>{if(!sugBox)return;const inp=e.target;
  if(e.key==='Escape'){hideSug();e.stopPropagation()}
  else if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();const bs=[...sugBox.querySelectorAll('button')],i=bs.indexOf(document.activeElement);const n=e.key==='ArrowDown'?(i<0?0:Math.min(i+1,bs.length-1)):i-1;n<0?sugBox.parentNode.querySelector('input').focus():bs[n].focus()}
  else if(e.key==='Enter'&&inp.dataset&&inp.dataset.sugv!==undefined){e.preventDefault();pickSug(inp)}},true);
document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.id==='symurl'){e.preventDefault();symFromInput()}});
document.addEventListener('paste',e=>{if(e.target.id!=='symurl')return;const f=[...(e.clipboardData?.files||[])].find(x=>/^image\//.test(x.type));if(f){e.preventDefault();symUpload(f)}});
document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.closest&&e.target.closest('.ppnew')){e.preventDefault();ppAdd(e.target.closest('.pp').querySelector('[data-ppadd]'))}});
document.addEventListener('pointerdown',e=>{if(sugBox&&!e.target.closest('.sugw'))hideSug()});
document.addEventListener('change',e=>{const t=e.target;if(t.id==='f-name'||t.id==='f-model')applyTemplate(t.id.slice(2),t.value);
  else if(t.id==='f-interval'&&$('#editf'))$('#editf').dataset.ivauto='';
  else if(t.id==='f-made'){$('#f-madehint').textContent='Steht meist auf dem Etikett';recalcExpiry()}
  else if(t.id==='f-life'||t.id==='f-lfrom'||t.id==='f-firstUse')recalcExpiry();
  else if(t.id==='f-expiry'&&$('#editf')){$('#editf').dataset.expauto=t.value?'':'1';recalcExpiry()}
  else if(t.id==='bf')bulkField();
  else if(t.id==='fplace'){placeF=t.value;sel.clear();renderInventory()}
  else if(t.id==='fsub'){placeF=t.value||siteOf(placeF)||'';sel.clear();renderInventory()}
  else if(t.id==='fperson'){personF=t.value;sel.clear();renderInventory()}
  else if(t.id==='fcat'){catF=t.value;sel.clear();renderInventory()}});
document.addEventListener('input',e=>{if(e.target.id==='zoom'){const t=camStream?.getVideoTracks()[0];t&&t.applyConstraints({advanced:[{zoom:+e.target.value}]}).catch(()=>{})}});
function fillFromCode(code){
  if(!$('#editf'))return doScan(code);
  const p=parseCode(code), set=(k,v)=>{const el=$('#f-'+k);if(el&&v)el.value=v};
  set('tag',p.raw);set('serial',p.serial);
  if(!$('#f-model').value){set('model',p.ref);if(p.ref)applyTemplate('model',p.ref,true)}
  if(!$('#f-batch').value)set('batch',p.batch);
  if(!$('#f-expiry').value)set('expiry',p.expiry);
  if(p.mfg&&!$('#f-made').value){set('made',$('#f-made').type==='month'?p.mfg.slice(0,7):fmtMon(p.mfg));$('#f-madehint').textContent='Aus '+p.mfgSrc+' gelesen, bitte prüfen';recalcExpiry()}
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
    else if(!nu){user=null;items=[];loaded=false;role='none';places=[];people=[];team=[];xfers=[];xitems=[];docs=[];staff=[];lastOut=null;applyLevel();if(channel){sb.removeChannel(channel);channel=null}closePanel();showAuth();if(authMode==='reset')setAuthMode('login')}
  },0));
  sb.auth.getSession().then(({data})=>{if(!data.session&&!user){showAuth()}});
}
// Set-Formular und Massenset: Auswahl ändern, Enter im Scanfeld
document.addEventListener('change',e=>{const t=e.target;if(t.id==='msa'||t.id==='msb'){mset[t.id==='msa'?'a':'b']=t.value;mset.pend=null;msetForm()}});
document.addEventListener('keydown',e=>{if(e.key!=='Enter')return;const t=e.target;if(t.id==='setsc'){e.preventDefault();setScan(t.value)}else if(t.id==='msc'){e.preventDefault();msetScan(t.value)}},true);
}

/* ---------- Neue Version automatisch laden (GitHub Pages hält index.html bis 10 Min. im Zwischenspeicher) ---------- */
(()=>{
  const mine=(document.querySelector('script[src*="app.js?v="]')?.getAttribute('src')||'').split('v=')[1]||'';
  if(!mine||!window.fetch)return;
  let busy=false;
  async function check(){
    if(busy)return;busy=true;
    try{
      const r=await fetch(location.pathname+'?_='+Date.now(),{cache:'reload'});const h=await r.text();
      const v=(h.match(/app\.js\?v=([0-9a-z]+)/)||[])[1];
      if(v&&v!==mine){
        const k='pb.upd',last=+(sessionStorage.getItem(k)||0);
        if(Date.now()-last>60000){sessionStorage.setItem(k,String(Date.now()));await fetch(location.pathname,{cache:'reload'}).catch(()=>{});location.reload();return}
      }
    }catch(e){}
    busy=false;
  }
  setTimeout(check,1500);
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')check()});
})();

/* ---------- iPhone: Menüleiste unten fest halten ----------
   Safari auf dem iPhone verschiebt nach dem Schließen der Tastatur oder einer
   Auswahlliste (z. B. Ort bei der Inventur) den sichtbaren Bereich gegenüber dem
   Seitenlayout. Fest positionierte Leisten wandern dann beim Scrollen mit und
   stehen mitten im Bild. Wir stoßen Safari nach dem Schließen kurz an und
   gleichen eine verbleibende Verschiebung über visualViewport aus. */
(function(){
  const vv=window.visualViewport,root=document.documentElement;if(!vv)return;
  const typing=()=>{const a=document.activeElement;return !!a&&a.matches('input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=button]),textarea,select,[contenteditable]')};
  let raf=0;
  function upd(){raf=0;
    let off=0;
    // nicht bei Zoom mit zwei Fingern und nicht, solange die Tastatur offen ist
    if(vv.scale<=1.01&&!typing())off=Math.round(window.innerHeight-(vv.offsetTop+vv.height));
    if(Math.abs(off)<2||Math.abs(off)>window.innerHeight/2)off=0;
    root.style.setProperty('--vvb',off+'px');
  }
  const q=()=>{if(!raf)raf=requestAnimationFrame(upd)};
  vv.addEventListener('resize',q);vv.addEventListener('scroll',q);addEventListener('scroll',q,{passive:true});
  // nach Tastatur/Auswahlliste: Safari neu ausrichten lassen
  function nudge(){setTimeout(()=>{if(typing())return;const y=window.scrollY;window.scrollTo(window.scrollX,y+1);window.scrollTo(window.scrollX,y);q()},250)}
  document.addEventListener('focusout',e=>{if(e.target.matches&&e.target.matches('input,textarea,select'))nudge()});
  document.addEventListener('change',e=>{if(e.target.matches&&e.target.matches('select'))nudge()});
  q();
})();
