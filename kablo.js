/* Yener Sitesi Fiber — kablo planı.
   kablo.html (data-page="view"): Türk Telekom'a gösterilen, sadece okunur sayfa.
   kablo-duzenle.html (data-page="edit"): yöneticinin düzenlediği sayfa (GitHub anahtarıyla kaydeder).
   Veri: data.json → public.network = {v, scale, nodes:[{id,type,x,y,label,ports?}], cables:[{id,type,pts:[{x,y,ref?}],note}], houses:{n:{tt,note}}, calib:{n:[x,y]}, updated}
   Bütün konumlar şema (plan) koordinatındadır; uydu görünümü bunları ev eşleşmelerinden kurulan bir dönüşümle fotoğrafa yansıtır.
   Ev durumu iki türlüdür: kablo evine kadar gidiyor (satışa hazır, yeşil) / gitmiyor (satışa hazır değil, siyah).
   Kayıt sadece public.network'ü değiştirir; ev, ödeme ve abonelik kayıtlarına dokunmaz. */
(() => {
  const PAGE = document.body.dataset.page === 'edit' ? 'edit' : 'view';
  const REPO = 'HErkanuzun/yener-fiber', FILE = 'data.json', BRANCH = 'main';
  const API = `https://api.github.com/repos/${REPO}/contents/${FILE}`;
  const PHOTO = 'uydu.jpg?v=1', PK = 2.5, PHOTO_W = 356*PK, PHOTO_H = 752*PK;   // fotoğraf ham 356×752; ekranda 2,5 katı
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const store = { get:k=>{try{return localStorage.getItem(k)}catch{return null}}, set:(k,v)=>{try{localStorage.setItem(k,v)}catch{}}, del:k=>{try{localStorage.removeItem(k)}catch{}} };
  const te = new TextEncoder(), td = new TextDecoder();
  const b64e = u8 => { let s=''; for (let i=0;i<u8.length;i+=0x8000) s += String.fromCharCode.apply(null, u8.subarray(i,i+0x8000)); return btoa(s); };
  const b64d = s => Uint8Array.from(atob(s.replace(/\s/g,'')), c => c.charCodeAt(0));
  const R1 = v => Math.round(v*10)/10;
  const F = 'font-family="Geist,Arial,Helvetica,sans-serif"';

  // ---------- şema geometrisi (app.js ile aynı) ----------
  const BUILDINGS = [{x:545,y:24,w:165,h:96,r:-1.5},{x:110,y:24,w:165,h:96,r:0},{x:327,y:167,w:165,h:96,r:0},{x:545,y:310,w:165,h:96,r:1.5},{x:110,y:310,w:165,h:96,r:-1.5},{x:327,y:453,w:165,h:96,r:-1.5},{x:545,y:596,w:165,h:96,r:0},{x:110,y:596,w:165,h:96,r:1.5},{x:327,y:739,w:165,h:96,r:1.5},{x:545,y:882,w:165,h:96,r:-1.5},{x:110,y:882,w:165,h:96,r:0},{x:327,y:1025,w:165,h:96,r:0},{x:545,y:1168,w:165,h:96,r:1.5},{x:110,y:1168,w:165,h:96,r:-1.5}]
    .sort((a,b)=> a.x-b.x || (a.x===327 ? a.y-b.y : b.y-a.y));
  const FULL = { plan:{x:70, y:0, w:950, h:1565}, photo:{x:0, y:0, w:PHOTO_W, h:PHOTO_H} };
  const toWorld = (b,lx,ly) => { const a=b.r*Math.PI/180, cx=b.w/2, cy=b.h/2, dx=lx-cx, dy=ly-cy; return {x:b.x+cx+dx*Math.cos(a)-dy*Math.sin(a), y:b.y+cy+dx*Math.sin(a)+dy*Math.cos(a)}; };
  function houseAt(x,y){
    for (let t=0;t<BUILDINGS.length;t++){ const b=BUILDINGS[t], a=-b.r*Math.PI/180, cx=b.x+b.w/2, cy=b.y+b.h/2, dx=x-cx, dy=y-cy;
      const lx = dx*Math.cos(a)-dy*Math.sin(a)+b.w/2, ly = dx*Math.sin(a)+dy*Math.cos(a)+b.h/2;
      if (lx>=0 && lx<=b.w && ly>=0 && ly<=b.h) return t*2 + (lx<b.w/2 ? 1 : 2); }
    return 0;
  }
  const houseCenter = n => { const t=Math.floor((n-1)/2), b=BUILDINGS[t]; return toWorld(b, n%2 ? b.w/4 : b.w*.75, b.h/2); };
  const houseCorners = n => { const t=Math.floor((n-1)/2), b=BUILDINGS[t], x0 = n%2 ? 0 : b.w/2; return [[x0,0],[x0+b.w/2,0],[x0+b.w/2,b.h],[x0,b.h]].map(([x,y])=>toWorld(b,x,y)); };

  // ---------- uydu fotoğrafı eşlemesi ----------
  // Fotoğrafta her binanın merkezi (ham piksel). Ev pinleri: tek numara solda, çift sağda. Yönetici "Evleri hizala" ile düzeltebilir.
  const PHOTO_BLD = [[141,517],[141,401],[140,297],[140,192],[145,97],[218,148],[210,249],[208,355],[189,467],[245,523],[259,416],[268,302],[283,205],[290,96]];
  const DEFAULT_PIN = n => { const [x,y] = PHOTO_BLD[Math.floor((n-1)/2)]; return [x + (n%2 ? -17 : 17), y]; };
  let WARP = null, WARP_KEY = '';
  function solve3(M, v){
    const A = M.map((r,i)=>[...r, v[i]]);
    for (let c=0;c<3;c++){ let p=c; for (let r=c+1;r<3;r++) if (Math.abs(A[r][c])>Math.abs(A[p][c])) p=r; [A[c],A[p]]=[A[p],A[c]];
      for (let r=0;r<3;r++) if (r!==c){ const f=A[r][c]/A[c][c]; for (let k=c;k<4;k++) A[r][k]-=f*A[c][k]; } }
    return [A[0][3]/A[0][0], A[1][3]/A[1][1], A[2][3]/A[2][2]];
  }
  function warp(){
    const key = JSON.stringify(NET.calib||{});
    if (WARP && WARP_KEY===key) return WARP;
    const C = []; for (let n=1;n<=28;n++){ const p=houseCenter(n), q=(NET.calib&&NET.calib[n])||DEFAULT_PIN(n); C.push({p, q:{x:q[0]*PK, y:q[1]*PK}}); }
    const M = [[0,0,0],[0,0,0],[0,0,0]], vx=[0,0,0], vy=[0,0,0];
    C.forEach(({p,q})=>{ const r=[p.x,p.y,1]; for (let i=0;i<3;i++){ for (let j=0;j<3;j++) M[i][j]+=r[i]*r[j]; vx[i]+=r[i]*q.x; vy[i]+=r[i]*q.y; } });
    const ax = solve3(M,vx), ay = solve3(M,vy);
    const aff = p => ({x:ax[0]*p.x+ax[1]*p.y+ax[2], y:ay[0]*p.x+ay[1]*p.y+ay[2]});
    const det = ax[0]*ay[1]-ax[1]*ay[0];
    const affInv = q => { const X=q.x-ax[2], Y=q.y-ay[2]; return {x:(ay[1]*X-ax[1]*Y)/det, y:(-ay[0]*X+ax[0]*Y)/det}; };
    C.forEach(c=>{ const a=aff(c.p); c.r={x:c.q.x-a.x, y:c.q.y-a.y}; });
    const corr = p => { let sw=0, sx=0, sy=0; for (const c of C){ const d2=(p.x-c.p.x)**2+(p.y-c.p.y)**2, w=1/((d2+30)**1.6); sw+=w; sx+=w*c.r.x; sy+=w*c.r.y; } return {x:sx/sw, y:sy/sw}; };
    const fwd = p => { const a=aff(p), c=corr(p); return {x:a.x+c.x, y:a.y+c.y}; };
    const inv = q => { let p = affInv(q); for (let i=0;i<14;i++){ const c=corr(p); p = affInv({x:q.x-c.x, y:q.y-c.y}); } return p; };
    WARP = {fwd, inv}; WARP_KEY = key; return WARP;
  }

  // ---------- renkler ----------
  const TT = {acik:{l:'BUSK\'a bağlı · satışa hazır', s:'BUSK\'a bağlı', c:'#2f9e62', ink:'#fff'},
              kapali:{l:'Bağlantı yok · satışa hazır değil', s:'Bağlantı yok', c:'#1d2230', ink:'#fff'}};
  const LEGACY = {aldi:'acik', cekildi:'acik', bekliyor:'acik', almadi:'kapali'};
  const CABLE = {omurga:{l:'Omurga (ADSS)', c:'#d64545', w:5}, drop:{l:'Ev bağlantısı', c:'#315bce', w:3}, yeralti:{l:'Yer altı / boru', c:'#8a5a2b', w:3.5, dash:'9 6'}};
  const NODE_NAME = {busk:'Direk + BUSK', pole:'Direk', splice:'Ek noktası', menhol:'Menhol', entry:'Giriş'};
  const SOCKETS = 8;
  // Fiber kablodaki lif renkleri (BUSK hangi liften besleniyor)
  const CORES = {kirmizi:['Kırmızı','#e03131'], sari:['Sarı','#f2c200'], yesil:['Yeşil','#2f9e44'], mavi:['Mavi','#1c7ed6'], turuncu:['Turuncu','#f76707'], kahverengi:['Kahverengi','#8d5a2b'],
                 gri:['Gri','#868e96'], beyaz:['Beyaz','#f1f3f5'], siyah:['Siyah','#212529'], mor:['Mor','#7048e8'], pembe:['Pembe','#f06595'], turkuaz:['Turkuaz','#15aabf']};
  const coreOf = d => d && d.core && CORES[d.core] ? {k:d.core, n:CORES[d.core][0], c:CORES[d.core][1]} : null;
  const coreDot = (d, sz=12) => { const c = coreOf(d); return c ? `<i class="core" style="width:${sz}px;height:${sz}px;background:${c.c}"></i>` : ''; };

  const DEFAULT_NET = () => ({scale:8, nodes:[
    {id:'B1', type:'busk', x:800, y:72,   label:'BUSK-4', core:'mavi',    ports:{}},
    {id:'B2', type:'busk', x:800, y:358,  label:'BUSK-3', core:'yesil',   ports:{}},
    {id:'B3', type:'busk', x:800, y:644,  label:'BUSK-2', core:'sari',    ports:{}},
    {id:'B4', type:'busk', x:800, y:1200, label:'BUSK-1', core:'kirmizi', ports:{}},
    {id:'D5', type:'pole', x:800, y:930,  label:'Direk (22 önü)'},
    {id:'D6', type:'pole', x:668, y:1308, label:'Direk (20 altı)'},
    {id:'M1', type:'menhol', x:430, y:1504, label:'Site giriş menholü'}   // 1. binanın sol alt köşesinden 40 m sağ, 30 m aşağı
  ], cables:[], houses:{}, calib:{}, split:{8:1, 26:1}, v:4});

  // ---------- durum ----------
  let DATA = null, NET = DEFAULT_NET(), TOKEN = null, dirty = false, editing = false;
  let view = store.get('yf_view') || 'plan', mode = 'connect', ctype = 'drop', sel = null, draft = null, hover = null, hoverT = null;
  let vbs = {plan:{...FULL.plan}, photo:{...FULL.photo}};
  const hist = [], future = [];
  const svg = $('plan');
  let photoData = null;

  const pubHouse = n => (DATA?.public?.houses?.[n]) || {};
  const hrec = n => NET.houses[n] || {};
  const node = id => NET.nodes.find(d=>d.id===id);
  const pos = p => { if (p.ref && p.ref[0]!=='h'){ const d=node(p.ref); if (d) return {x:d.x, y:d.y}; } return {x:p.x, y:p.y}; };
  const hasDrop = n => NET.cables.some(c=>c.pts[0].ref==='h'+n || c.pts[c.pts.length-1].ref==='h'+n);
  const ttSet = n => { const v = hrec(n).tt; return v ? (LEGACY[v]||v) : ''; };
  const linked = n => hasDrop(n) || socketsOf(n).length > 0;   // BUSK soketine yazılan ya da kablosu çizilen ev bağlıdır
  const ttOf = n => ttSet(n) || (linked(n) ? 'acik' : 'kapali');   // ödeme/katılım bilgisi kullanılmaz
  // Türk Telekom'un interneti açtığı daireler (houses[n].net = ["26A"] gibi)
  const netUnits = n => ttOf(n)==='acik' ? (hrec(n).net||[]).map(String).filter(u=>unitsOf(n).includes(u)) : [];
  const netState = n => { if (ttOf(n)!=='acik') return 'none'; const k = netUnits(n).length; return k===0 ? 'wait' : k===unitsOf(n).length ? 'on' : 'part'; };
  const statusShort = n => ({none:'Bağlantı yok', wait:'Bağlı · internet bekliyor', on:'Bağlı · internet açık', part:'Bağlı · '+netUnits(n).join(', ')+' internet açık'})[netState(n)];
  const NET_C = '#1c7ed6';
  const wifi = (x, y, r=11) => `<g pointer-events="none"><circle cx="${x}" cy="${y}" r="${r}" fill="${NET_C}" stroke="#fff" stroke-width="2.2"/><path d="M ${R1(x-r*.5)} ${R1(y-r*.05)} Q ${x} ${R1(y-r*.6)} ${R1(x+r*.5)} ${R1(y-r*.05)} M ${R1(x-r*.27)} ${R1(y+r*.2)} Q ${x} ${R1(y-r*.1)} ${R1(x+r*.27)} ${R1(y+r*.2)}" stroke="#fff" stroke-width="${R1(r*.17)}" fill="none" stroke-linecap="round"/><circle cx="${x}" cy="${R1(y+r*.45)}" r="${R1(r*.13)}" fill="#fff"/></g>`;
  const V = p => view==='photo' ? warp().fwd(p) : p;               // şema → ekran
  const U = q => view==='photo' ? warp().inv(q) : q;               // ekran → şema
  const segLen = pts => { let s=0; for (let i=1;i<pts.length;i++){ const a=pos(pts[i-1]), b=pos(pts[i]); s+=Math.hypot(b.x-a.x,b.y-a.y); } return s/(NET.scale||8); };
  const uid = p => { let k=1; while (NET.nodes.some(d=>d.id===p+k) || NET.cables.some(c=>c.id===p+k)) k++; return p+k; };
  const busks = () => NET.nodes.filter(d=>d.type==='busk').sort((a,b)=>(+(a.label.match(/\d+/)||[99])[0])-(+(b.label.match(/\d+/)||[99])[0]) || b.y-a.y);
  const portsOf = d => (d && d.ports) || {};
  const usedSockets = d => Object.values(portsOf(d)).filter(p=>p && (p.house || p.note)).length;
  const fmtDate = iso => new Date(iso).toLocaleString('tr-TR',{day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit'});

  // ---------- türetilen bilgiler ----------
  function buskFrom(id){
    if (!id || id[0]==='h') return null;
    const seen = new Set([id]), q = [id];
    while (q.length){ const cur=q.shift(), d=node(cur); if (d && d.type==='busk') return d;
      for (const c of NET.cables){ const a=c.pts[0].ref, b=c.pts[c.pts.length-1].ref; const o = a===cur ? b : b===cur ? a : null;
        if (o && o[0]!=='h' && !seen.has(o)){ seen.add(o); q.push(o); } } }
    return null;
  }
  function cableInfo(c){
    const ends=[c.pts[0], c.pts[c.pts.length-1]]; let house=0, other=null;
    for (const e of ends){ if (e.ref && e.ref[0]==='h') house = house || +e.ref.slice(1); else if (e.ref) other = other || e.ref; }
    const jumps = []; c.pts.slice(1,-1).forEach(p=>{ const q=pos(p), n=houseAt(q.x,q.y); if (n && n!==house && !jumps.includes(n)) jumps.push(n); });
    return {house, other, busk: house ? buskFrom(other) : null, jumps, len:segLen(c.pts)};
  }
  // İkiye bölünmüş evlerde (8, 26) her daire ayrı hat alır: soketlerde "26A", "26B" diye geçer
  const unitsOf = n => NET.split && NET.split[n] ? [n+'A', n+'B'] : [String(n)];
  const unitHouse = u => parseInt(u, 10) || 0;
  const unitVal = u => /^\d+$/.test(String(u)) ? +u : String(u);
  const allUnits = () => Array.from({length:28},(_,i)=>unitsOf(i+1)).flat();
  function socketOfUnit(u){ for (const d of busks()) for (const [k,p] of Object.entries(portsOf(d))) if (p && p.house!=null && String(p.house)===String(u)) return {busk:d, k:+k}; return null; }
  function socketsOf(n){ const r=[]; for (const d of busks()) for (const [k,p] of Object.entries(portsOf(d))) if (p && p.house!=null && unitHouse(p.house)===n) r.push({busk:d, k:+k, u:String(p.house)}); return r.sort((a,b)=>a.u.localeCompare(b.u)); }
  const socketOf = n => socketsOf(n)[0] || null;
  function autoSocket(d, n){   // evin soketi olmayan dairelerini bu BUSK'ın boş soketlerine yazar; yazılan soket numaralarını döndürür
    const got = []; if (!d || d.type!=='busk' || !n) return got; d.ports ||= {};
    for (const u of unitsOf(n)){ if (socketOfUnit(u)) continue;
      for (let k=1;k<=SOCKETS;k++) if (!d.ports[k] || !(d.ports[k].house || d.ports[k].note)){ d.ports[k] = {...(d.ports[k]||{}), house:unitVal(u)}; got.push(k); break; } }
    return got;
  }
  const sockText = (sk, n) => sk.map(x=> NET.split?.[n] ? `S${x.k} (${x.u.slice(-1)})` : `S${x.k}`).join(', ');
  function houseInfo(n){
    const cs = NET.cables.filter(c=>c.pts[0].ref==='h'+n || c.pts[c.pts.length-1].ref==='h'+n).map(c=>({c, ...cableInfo(c)}));
    const sk = socketsOf(n), jumps = [...new Set(cs.flatMap(x=>x.jumps))];
    const busk = sk[0]?.busk || cs.map(x=>x.busk).find(Boolean) || null;
    return {cables:cs, jumps, busk, sockets: sk, missing: unitsOf(n).length - sk.length, len:cs.reduce((s,x)=>s+x.len,0)};
  }
  function buskHouses(d){ const s = []; for (let n=1;n<=28;n++){ if (houseInfo(n).busk?.id===d.id) s.push(n); } return s; }

  // odak: seçili BUSK/ev/kabloyla ilgili olanlar öne çıkar, diğerleri soluklaşır
  function focusSet(){
    if (!sel) return null;
    const H = new Set(), C = new Set(), N = new Set();
    const addCable = c => { C.add(c.id); c.pts.forEach(p=>{ if (p.ref){ if (p.ref[0]==='h') H.add(+p.ref.slice(1)); else N.add(p.ref); } }); };
    if (sel.kind==='node'){ const d=node(sel.id); if (!d) return null; N.add(d.id);
      if (d.type==='busk') buskHouses(d).forEach(n=>{ H.add(n); NET.cables.forEach(c=>{ if (c.pts[0].ref==='h'+n || c.pts[c.pts.length-1].ref==='h'+n) addCable(c); }); });
      NET.cables.forEach(c=>{ if (c.pts.some(p=>p.ref===d.id)) addCable(c); }); }
    else if (sel.kind==='house'){ H.add(sel.n); const hi=houseInfo(sel.n); hi.cables.forEach(x=>addCable(x.c)); if (hi.busk) N.add(hi.busk.id); }
    else if (sel.kind==='cable'){ const c=NET.cables.find(x=>x.id===sel.id); if (!c) return null; addCable(c); }
    return {H, C, N};
  }

  // ---------- çizim ----------
  const roofPath = b => `M 8 5 L ${b.w-12} 0 L ${b.w} 14 L ${b.w-5} ${b.h-8} L ${b.w-18} ${b.h} L 0 ${b.h-4} Z`;
  function planSVG(forExport){
    const P = view==='photo', FS = forExport ? null : focusSet();
    const dimO = PAGE==='view' ? .16 : .3;
    const op = (kind, key) => !FS ? 1 : (FS[kind].has(key) ? 1 : dimO);
    const selH = sel?.kind==='house' ? sel.n : 0, selC = sel?.kind==='cable' ? sel.id : null, selN = sel?.kind==='node' ? sel.id : null;
    let o = '';
    if (P){
      o += `<image href="${forExport ? photoData : PHOTO}" x="0" y="0" width="${PHOTO_W}" height="${PHOTO_H}" preserveAspectRatio="none"/>`;
      o += `<rect x="0" y="0" width="${PHOTO_W}" height="${PHOTO_H}" fill="#0f172a" opacity="${FS?.18:.06}"/>`;
      for (let n=1;n<=28;n++){
        const cs = houseCorners(n).map(V), st = ttOf(n), t = TT[st], c = V(houseCenter(n)), on = op('H',n), s = n===selH, hv = hoverT==='h'+n;
        o += `<g opacity="${on}"><polygon points="${cs.map(p=>`${R1(p.x)},${R1(p.y)}`).join(' ')}" fill="${t.c}" fill-opacity="${st==='acik'?.42:.38}" stroke="${s?'#ff8a00':hv?'#2f9e62':'#fff'}" stroke-width="${s||hv?4:1.5}" ${hv?'stroke-dasharray="7 4"':''} ${forExport?'':`data-house="${n}"`} style="cursor:pointer"/>
          <g pointer-events="none">${(()=>{ const lb = NET.split?.[n] ? n+'AB' : String(n), w = lb.length>2 ? 42 : 30; return `<rect x="${R1(c.x-w/2)}" y="${R1(c.y-12)}" width="${w}" height="24" rx="8" fill="${t.c}" stroke="#fff" stroke-width="2"/><text x="${R1(c.x)}" y="${R1(c.y+6)}" text-anchor="middle" font-size="16" font-weight="800" fill="${t.ink}" ${F}>${lb}</text>${['on','part'].includes(netState(n))?wifi(R1(c.x+w/2+4), R1(c.y-12), 9):''}`; })()}</g></g>`;
      }
    } else {
      o += `<rect x="-3000" y="-3000" width="8000" height="8000" fill="#fbfaf6"/>`;
      o += `<path d="M 300 0 L 300 1330 M 520 0 L 520 1330 M 760 0 L 760 1330" stroke="#efebe2" stroke-width="22" fill="none" stroke-linecap="round"/>`;
      o += `<path d="M 60 1330 L 1010 1330" stroke="#e7e1d4" stroke-width="30" fill="none"/>`;
      o += `<rect x="370" y="1345" width="120" height="220" fill="#ece6d9"/><text x="430" y="1395" text-anchor="middle" font-size="13" font-weight="800" fill="#a2967f" letter-spacing="2" ${F}>SİTE GİRİŞİ</text><text x="430" y="1413" text-anchor="middle" font-size="16" fill="#a2967f" ${F}>▲</text>`;
      BUILDINGS.forEach((b,t)=>{
        const L=t*2+1, R=t*2+2, f=roofPath(b), id=`rf${t}${forExport?'e':''}`;
        const half = (n,pts) => `<polygon points="${pts}" fill="${TT[ttOf(n)].c}" stroke="#fff" stroke-width="3" ${forExport?'':`data-house="${n}"`} style="cursor:pointer"/>`;
        const lab = (n,x) => `<text x="${x}" y="${b.h/2+(NET.split?.[n]?3:9)}" text-anchor="middle" font-size="26" font-weight="800" fill="${TT[ttOf(n)].ink}" ${F} pointer-events="none">${n}</text>${NET.split?.[n]?`<text x="${x}" y="${b.h/2+24}" text-anchor="middle" font-size="12.5" font-weight="800" fill="${TT[ttOf(n)].ink}" opacity=".85" letter-spacing="1" ${F} pointer-events="none">A · B</text>`:''}`;
        const ring = (n,col,dash) => (n===L||n===R) ? `<rect x="${n===L?3:b.w/2+3}" y="3" width="${b.w/2-6}" height="${b.h-6}" fill="none" stroke="${col}" stroke-width="4.5" rx="5" ${dash?'stroke-dasharray="7 4"':''} pointer-events="none"/>` : '';
        o += `<g transform="translate(${b.x} ${b.y}) rotate(${b.r} ${b.w/2} ${b.h/2})">
          <path d="${f}" fill="#b7a28d" opacity=".3" transform="translate(4 5)"/>
          <clipPath id="${id}"><path d="${f}"/></clipPath>
          <g clip-path="url(#${id})"><g opacity="${op('H',L)}">${half(L,`0,0 ${b.w/2},0 ${b.w/2},${b.h} 0,${b.h}`)}</g><g opacity="${op('H',R)}">${half(R,`${b.w/2},0 ${b.w},0 ${b.w},${b.h} ${b.w/2},${b.h}`)}</g></g>
          <path d="${f}" fill="none" stroke="#9a866f" stroke-width="2" pointer-events="none"/>
          <path d="M ${b.w/2} 4 L ${b.w/2} ${b.h-3}" stroke="#fff" stroke-width="3" pointer-events="none"/>
          <g opacity="${op('H',L)}">${lab(L,b.w/4)}${netState(L)!=='none'&&netState(L)!=='wait'?wifi(b.w/2-16,18):''}</g><g opacity="${op('H',R)}">${lab(R,b.w*.75)}${netState(R)!=='none'&&netState(R)!=='wait'?wifi(b.w-18,20):''}</g>
          ${!forExport && hoverT && hoverT[0]==='h' ? ring(+hoverT.slice(1),'#2f9e62',true) : ''}${selH ? ring(selH,'#ff8a00') : ''}
          <text x="${b.w/2}" y="${b.h+19}" text-anchor="middle" font-size="11" font-weight="700" fill="#9aa1ad" letter-spacing="1.5" ${F} pointer-events="none">${t+1}. BİNA</text>
        </g>`;
      });
    }
    const drawCable = (c, isDraft) => {
      const st = CABLE[c.type] || CABLE.drop, Pts = c.pts.map(p=>V(pos(p))); if (Pts.length<2) return '';
      const d = 'M ' + Pts.map(p=>`${R1(p.x)} ${R1(p.y)}`).join(' L ');
      const on = c.id===selC, o1 = isDraft ? 1 : op('C', c.id);
      let s = `<g opacity="${o1}">`;
      if (!forExport && !isDraft) s += `<path d="${d}" stroke="transparent" stroke-width="18" fill="none" data-cable="${c.id}" style="cursor:pointer"/>`;
      if (on) s += `<path d="${d}" stroke="#ff8a00" stroke-width="${st.w+8}" fill="none" stroke-linejoin="round" stroke-linecap="round" opacity=".45" pointer-events="none"/>`;
      s += `<path d="${d}" stroke="#fff" stroke-width="${st.w+3.5}" fill="none" stroke-linejoin="round" stroke-linecap="round" opacity=".92" pointer-events="none"/>`;
      s += `<path d="${d}" stroke="${st.c}" stroke-width="${st.w}" fill="none" stroke-linejoin="round" stroke-linecap="round" ${st.dash?`stroke-dasharray="${st.dash}"`:''} pointer-events="none"/>`;
      [0, c.pts.length-1].forEach(i=>{ const r=c.pts[i].ref, p=Pts[i]; if (!r || r[0]==='h') s += `<circle cx="${R1(p.x)}" cy="${R1(p.y)}" r="${r?5.5:3.5}" fill="${st.c}" stroke="#fff" stroke-width="2" pointer-events="none"/>`; });
      if (!isDraft){
        const info = cableInfo(c);
        c.pts.slice(1,-1).forEach(p=>{ const q0=pos(p), n=houseAt(q0.x,q0.y); if (n && n!==info.house){ const q=V(q0); s += `<g pointer-events="none"><circle cx="${R1(q.x)}" cy="${R1(q.y)}" r="12" fill="#f08c00" stroke="#fff" stroke-width="2.5"/><path d="M ${R1(q.x-5)} ${R1(q.y+3)} Q ${R1(q.x)} ${R1(q.y-8)} ${R1(q.x+5)} ${R1(q.y+3)}" stroke="#fff" stroke-width="2.4" fill="none" stroke-linecap="round"/></g>`; } });
        if (on && !forExport){ const k=Math.floor((Pts.length-1)/2), a=Pts[k], b=Pts[k+1]||a, mx=(a.x+b.x)/2, my=(a.y+b.y)/2;
          s += `<g pointer-events="none"><rect x="${R1(mx-30)}" y="${R1(my-27)}" width="60" height="20" rx="10" fill="#0f172a"/><text x="${R1(mx)}" y="${R1(my-13)}" text-anchor="middle" font-size="12" font-weight="700" fill="#fff" ${F}>~${Math.round(info.len)} m</text></g>`;
          if (editing && (mode==='move'||mode==='connect')) c.pts.forEach((p,i)=>{ const q=Pts[i], fixed = p.ref && p.ref[0]!=='h';
            if (!fixed) s += `<circle cx="${R1(q.x)}" cy="${R1(q.y)}" r="8" fill="#ff8a00" stroke="#0f172a" stroke-width="2" data-handle="${c.id}:${i}" style="cursor:move"/>`; });
        }
      }
      return s + '</g>';
    };
    const order = {yeralti:0, drop:1, omurga:2};
    [...NET.cables].sort((a,b)=>(order[a.type]??1)-(order[b.type]??1)).forEach(c=>{ o += drawCable(c,false); });
    if (draft && !forExport){
      const pts = hover ? [...draft.pts, hover] : draft.pts;
      o += drawCable({type:draft.type, pts}, true);
      draft.pts.forEach(p=>{ const q=V(pos(p)); o += `<circle cx="${R1(q.x)}" cy="${R1(q.y)}" r="5" fill="#fff" stroke="#0f172a" stroke-width="2" pointer-events="none"/>`; });
    }
    NET.nodes.forEach(d=>{
      const q = V(d), x = R1(q.x), y = R1(q.y), on = d.id===selN, o1 = op('N', d.id);
      const attr = forExport ? '' : `data-node="${d.id}" style="cursor:${editing&&mode==='move'?'move':editing&&mode==='connect'?'crosshair':'pointer'}"`;
      let s = `<g opacity="${o1}">`;
      if (!forExport && hoverT===d.id) s += `<circle cx="${x}" cy="${y}" r="28" fill="none" stroke="#2f9e62" stroke-width="4" stroke-dasharray="6 4"/>`;
      if (on) s += `<circle cx="${x}" cy="${y}" r="28" fill="#ff8a00" opacity=".28"/>`;
      const lbl = (tx, ty, txt, size, col) => (P ? `<text x="${tx}" y="${ty}" font-size="${size}" font-weight="800" fill="none" stroke="#fff" stroke-width="5" stroke-linejoin="round" ${F} pointer-events="none">${esc(txt)}</text>` : '')
        + `<text x="${tx}" y="${ty}" font-size="${size}" font-weight="800" fill="${col}" ${F} pointer-events="none">${esc(txt)}</text>`;
      if (d.type==='busk'){
        s += `<circle cx="${x}" cy="${y}" r="9" fill="#6b7280" stroke="#fff" stroke-width="2.5"/>`;
        const cr = coreOf(d);
        s += `<g ${attr}><rect x="${x-24}" y="${y-19}" width="48" height="38" rx="8" fill="#0f766e" stroke="#fff" stroke-width="3"/><text x="${x}" y="${y+7}" text-anchor="middle" font-size="20" font-weight="800" fill="#fff" ${F}>${esc(d.label.replace(/^BUSK-?/i,'B'))}</text>${cr?`<circle cx="${x+22}" cy="${y-17}" r="8" fill="${cr.c}" stroke="#fff" stroke-width="2.5"/>`:''}</g>`;
        s += lbl(x+31, y-3, d.label + (cr ? ` · ${cr.n} lif` : ''), 19, '#0f766e');
        s += `<g pointer-events="none">${P?`<rect x="${x+28}" y="${y+3}" width="${SOCKETS*11+40}" height="17" rx="5" fill="#fff" opacity=".9"/>`:''}${Array.from({length:SOCKETS},(_,i)=>{ const u = portsOf(d)[i+1]; const f = u && (u.house||u.note); return `<rect x="${x+31+i*11}" y="${y+6}" width="8.5" height="11" rx="2" fill="${f?'#0f766e':'#fff'}" stroke="#0f766e" stroke-width="1.3"/>`; }).join('')}<text x="${x+31+SOCKETS*11+3}" y="${y+16}" font-size="12.5" font-weight="700" fill="#475569" ${F}>${usedSockets(d)}/${SOCKETS}</text></g>`;
      } else if (d.type==='pole'){
        s += `<g ${attr}><circle cx="${x}" cy="${y}" r="11" fill="#6b7280" stroke="#fff" stroke-width="3"/><circle cx="${x}" cy="${y}" r="3.5" fill="#fff"/></g>`;
        s += lbl(x+17, y+6, d.label, 15, '#374151');
      } else if (d.type==='menhol' || d.type==='entry'){
        s += `<g ${attr}><circle cx="${x}" cy="${y}" r="17" fill="#7c3aed" stroke="#fff" stroke-width="3"/><circle cx="${x}" cy="${y}" r="9" fill="none" stroke="#fff" stroke-width="2"/><path d="M ${x-9} ${y} L ${x+9} ${y} M ${x} ${y-9} L ${x} ${y+9}" stroke="#fff" stroke-width="1.6"/></g>`;
        s += lbl(x+24, y+6, d.label, 16, '#6d28d9');
      } else {
        s += `<g ${attr}><circle cx="${x}" cy="${y}" r="8" fill="#fff" stroke="#0f766e" stroke-width="3.5"/></g>`;
        s += lbl(x+13, y+5, d.label, 13, '#0f766e');
      }
      o += s + '</g>';
    });
    if (!forExport && editing && P && mode==='calib'){
      for (let n=1;n<=28;n++){ const q=(NET.calib&&NET.calib[n])||DEFAULT_PIN(n), x=R1(q[0]*PK), y=R1(q[1]*PK), moved = !!(NET.calib&&NET.calib[n]);
        o += `<g data-pin="${n}" style="cursor:move"><circle cx="${x}" cy="${y}" r="16" fill="${moved?'#f08c00':'#0f172a'}" stroke="#fff" stroke-width="3"/><text x="${x}" y="${y+5.5}" text-anchor="middle" font-size="14" font-weight="800" fill="#fff" ${F} pointer-events="none">${n}</text></g>`; }
    }
    return o;
  }
  function drawSvg(){ const vb = vbs[view]; svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`); svg.innerHTML = planSVG(false); }
  function render(){
    drawSvg();
    svg.classList.toggle('cross', editing && (mode==='draw' || mode==='connect'));
    svg.classList.toggle('place', editing && ['pole','busk','splice','menhol'].includes(mode));
    document.querySelectorAll('[data-view]').forEach(b=>b.classList.toggle('on', b.dataset.view===view));
    renderSide(); renderLegend(); renderTop();
    if (PAGE==='edit'){ renderHint(); renderTools(); }
  }

  // ---------- yan panel ----------
  function renderLegend(){
    $('legend').innerHTML = Object.values(TT).map(v=>`<span style="grid-column:span 2"><i style="background:${v.c}"></i>${v.l}</span>`).join('')
      + `<span><i class="ln" style="background:#d64545"></i>Omurga kablo</span><span><i class="ln" style="background:#315bce"></i>Ev bağlantısı</span>
      <span><i class="dash"></i>Yer altı / boru</span><span><i class="dot" style="background:#f08c00"></i>Çatıdan atlama</span>
      <span><i style="background:#0f766e"></i>Direk + BUSK</span><span><i class="dot" style="background:#6b7280"></i>Galvaniz direk</span>
      <span><i class="dot" style="background:#7c3aed"></i>Menhol</span><span><i class="dot" style="background:${NET_C}"></i>İnternet açık (TT)</span>`;
  }
  function renderTop(){
    if (!$('kpis')) return;
    let open=0, jumps=0; for (let n=1;n<=28;n++) if (ttOf(n)==='acik') open++;
    NET.cables.forEach(c=>{ jumps += cableInfo(c).jumps.length; });
    const B = busks(), used = B.reduce((s,d)=>s+usedSockets(d),0), cap = B.length*SOCKETS, total = NET.cables.reduce((s,c)=>s+segLen(c.pts),0);
    $('kpis').innerHTML = `<div class="kpi"><b style="color:#2f9e62">${open}<span style="font-size:14px;color:#98a2b3"> / 28</span></b><small>BUSK'a bağlı ev</small><div class="bar"><i style="width:${open/28*100}%;background:#2f9e62"></i></div></div>
      ${(()=>{ let on=0, all=0; for (let n=1;n<=28;n++) if (ttOf(n)==='acik'){ all+=unitsOf(n).length; on+=netUnits(n).length; } return `<div class="kpi"><b style="color:${NET_C}">${on}<span style="font-size:14px;color:#98a2b3"> / ${all}</span></b><small>İnternet açılan hat</small><div class="bar"><i style="width:${all?on/all*100:0}%;background:${NET_C}"></i></div></div>`; })()}
      <div class="kpi"><b style="color:#0f766e">${used}<span style="font-size:14px;color:#98a2b3"> / ${cap}</span></b><small>Dolu soket · ${B.length} BUSK</small><div class="bar"><i style="width:${cap?used/cap*100:0}%;background:#0f766e"></i></div></div>
      <div class="kpi"><b>~${Math.round(total)} m</b><small>Kablo · ${jumps} çatı atlama</small><div class="bar"><i style="width:100%;background:#e4e8ef"></i></div></div>`;
  }
  function portTile(d, k){
    const u = portsOf(d)[k] || {}, n = u.house!=null ? unitHouse(u.house) : 0, t = n ? TT[ttOf(n)] : null, hl = sel?.kind==='house' && sel.n===n;
    if (!n && !u.note) return `<div class="port empty"><span class="pn">${k}</span><b>Boş</b></div>`;
    return `<div class="port ${hl?'hl':''}" style="${t?`border-left-color:${t.c}`:''}" ${n?`data-pick="${n}"`:''}><span class="pn">${k}</span><b>${n?'Kapı '+esc(u.house):esc(u.note)}</b><small>${n ? (u.note ? esc(u.note) : (netUnits(n).includes(String(u.house)) ? '📶 İnternet açık' : 'İnternet bekliyor')) : '&nbsp;'}</small></div>`;
  }
  function buskCard(d){
    const used = usedSockets(d), hs = buskHouses(d), on = sel?.kind==='node' && sel.id===d.id;
    return `<article class="busk ${on?'on':''}" data-busk="${d.id}"><div class="busk-h"><span class="bx" ${coreOf(d)?`style="box-shadow:inset 0 -5px 0 ${coreOf(d).c}"`:''}>${esc(d.label.replace(/^BUSK-?/i,'B'))}</span><span><b>${esc(d.label)}</b><small>${coreOf(d)?`${coreDot(d,10)} ${coreOf(d).n} liften besleniyor · `:''}${hs.length} ev bağlı</small></span><span class="cnt"><strong>${used}/${SOCKETS}</strong>soket dolu</span></div>
      <div class="ports">${Array.from({length:SOCKETS},(_,i)=>portTile(d,i+1)).join('')}</div></article>`;
  }
  function renderSide(){
    $('buskCards').innerHTML = busks().map(buskCard).join('') || '<p class="note">Henüz BUSK yok.</p>';
    const B = busks(); $('buskSum').textContent = `${B.length} kutu · ${B.reduce((s,d)=>s+usedSockets(d),0)}/${B.length*SOCKETS} soket`;
    $('houseRows').innerHTML = Array.from({length:28},(_,i)=>i+1).map(n=>{
      const hi = houseInfo(n), t = TT[ttOf(n)];
      return `<tr data-pick="${n}" class="${sel?.kind==='house'&&sel.n===n?'on':''}"><td><b>${n}</b>${NET.split?.[n]?' <span class="tag">A·B</span>':''}</td><td><span class="dot" style="background:${t.c}"></span>${statusShort(n)}${['on','part'].includes(netState(n))?' 📶':''}</td>
        <td>${hi.busk?`${esc(hi.busk.label)}${hi.sockets.length?` <span class="tag teal">${sockText(hi.sockets,n)}</span>`:''}`:'<span class="muted">—</span>'}</td>
        <td>${hi.jumps.length?hi.jumps.map(j=>`<span class="tag jump">${j}</span>`).join(''):'<span class="muted">—</span>'}</td><td>${hi.len?`~${Math.round(hi.len)} m`:'<span class="muted">—</span>'}</td></tr>`;
    }).join('');
    renderDetail();
  }
  function renderDetail(){
    const box = $('detail'); if (!sel){ box.innerHTML = PAGE==='edit' ? guideHTML() : ''; return; }
    if (sel.kind==='house'){
      const n = sel.n, hi = houseInfo(n), r = hrec(n), t = TT[ttOf(n)];
      box.innerHTML = `<section class="card"><button class="x" data-close>×</button><h2>Kapı No ${n}${NET.split?.[n]?' <span class="tag">2 daire · A/B</span>':''}</h2>
        <p class="sub" style="margin-top:8px"><span class="pill" style="background:${t.c};color:${t.ink}">${t.l}</span> ${ttOf(n)==='acik'?`<span class="pill" style="background:${netUnits(n).length?NET_C:'#eef2f7'};color:${netUnits(n).length?'#fff':'#475569'}">${netUnits(n).length?'📶 '+(netState(n)==='on'?'İnternet açık':netUnits(n).join(', ')+' internet açık'):'İnternet bekliyor'}</span>`:''}</p>
        ${editing?`<div class="field"><span>Durum</span><select id="fTT"><option value="" ${!ttSet(n)?'selected':''}>Otomatik (soket/kabloya göre) — şu an: ${TT[linked(n)?'acik':'kapali'].s}</option>${Object.entries(TT).map(([k,v])=>`<option value="${k}" ${ttSet(n)===k?'selected':''}>${v.l}</option>`).join('')}</select></div>`:''}
        <dl class="kv"><dt>BUSK</dt><dd>${hi.busk?esc(hi.busk.label):'—'}</dd><dt>Soket</dt><dd>${hi.sockets.length?hi.sockets.map(x=>`<span class="tag teal">${NET.split?.[n]?x.u+' → ':''}${x.k}. soket</span>`).join(''):hi.busk?'Atanmadı':'—'}${editing&&hi.busk&&hi.missing>0?` <button class="kbtn sm" data-act="autoSock">Boş sokete ata</button>`:''}</dd>
        <dt>Kablo</dt><dd>${hi.len?`~${Math.round(hi.len)} m`:'—'}</dd><dt>Çatı atlama</dt><dd>${hi.jumps.length?hi.jumps.map(j=>`<span class="tag jump">Kapı ${j} çatısı</span>`).join(''):'Yok'}</dd>
        ${!editing&&r.note?`<dt>Not</dt><dd>${esc(r.note)}</dd>`:''}</dl>
        ${editing&&ttOf(n)==='acik'?`<div class="field"><span>Türk Telekom interneti açtı mı?</span>${unitsOf(n).map(u=>`<label style="display:flex;gap:8px;align-items:center;color:var(--k-ink);font-weight:600"><input type="checkbox" data-net="${u}" ${netUnits(n).includes(u)?'checked':''} style="width:auto">${NET.split?.[n]?'Daire '+u.slice(-1)+': ':''}İnternet açıldı</label>`).join('')}</div>`:''}
        ${editing?`<label class="field" style="display:flex;gap:8px;align-items:center;color:var(--k-ink)"><input type="checkbox" id="fSplit" ${NET.split?.[n]?'checked':''} style="width:auto">Ev 2 daireye bölünmüş (A ve B ayrı hat)</label>`:''}
        ${editing?`<div class="field"><span>Not (TT ekibi görür)</span><textarea id="fNote" placeholder="ör. Kablo mutfak penceresinden giriyor">${esc(r.note||'')}</textarea></div>
        <p class="note">Kablo çekmek için planda bu evi basılı tut ve bir BUSK'ın üstüne bırak.</p><div class="btnrow"><button class="kbtn sm" data-act="drawFrom">✏️ Noktalı çiz (çatı atlamalı)</button></div>`:''}</section>`;
    } else if (sel.kind==='cable'){
      const c = NET.cables.find(x=>x.id===sel.id); if (!c){ sel=null; return renderDetail(); }
      const info = cableInfo(c), name = p => p.ref ? (p.ref[0]==='h' ? 'Kapı '+p.ref.slice(1) : esc(node(p.ref)?.label||p.ref)) : 'Serbest nokta';
      box.innerHTML = `<section class="card"><button class="x" data-close>×</button><h2>${CABLE[c.type].l}</h2><p class="sub">${name(c.pts[0])} → ${name(c.pts[c.pts.length-1])}</p>
        ${editing?`<div class="field"><span>Kablo türü</span><select id="fType">${Object.entries(CABLE).map(([k,v])=>`<option value="${k}" ${c.type===k?'selected':''}>${v.l}</option>`).join('')}</select></div>`:''}
        <dl class="kv"><dt>Uzunluk</dt><dd>~${Math.round(info.len)} m</dd><dt>Ev</dt><dd>${info.house?'Kapı '+info.house:'—'}</dd><dt>BUSK</dt><dd>${info.busk?esc(info.busk.label):'—'}</dd>
        <dt>Çatı atlama</dt><dd>${info.jumps.length?info.jumps.map(j=>`<span class="tag jump">Kapı ${j}</span>`).join(''):'Yok'}</dd>${!editing&&c.note?`<dt>Not</dt><dd>${esc(c.note)}</dd>`:''}</dl>
        ${editing?`<div class="field"><span>Not</span><textarea id="fCNote">${esc(c.note||'')}</textarea></div>
        <p class="note"><b>Çatı atlama:</b> kablonun üstüne çift tıkla, çıkan turuncu noktayı atlanan evin çatısına sürükle. Noktaya çift tıklarsan silinir.</p>
        <div class="btnrow"><button class="kbtn sm danger" data-act="delCable">Kabloyu sil</button></div>`:''}</section>`;
    } else if (sel.kind==='node'){
      const d = node(sel.id); if (!d){ sel=null; return renderDetail(); }
      const conn = NET.cables.filter(c=>c.pts.some(p=>p.ref===d.id)).length;
      box.innerHTML = `<section class="card"><button class="x" data-close>×</button><h2>${esc(d.label)}</h2><p class="sub">${NODE_NAME[d.type]||''} · ${conn} kablo bağlı</p>
        ${editing?`<div class="field"><span>Adı</span><input id="fLabel" value="${esc(d.label)}"></div>`:''}
        ${d.type==='busk'?(editing?`<div class="field"><span>Fiber lif rengi (hangi liften besleniyor)</span><select id="fCore"><option value="">Seçilmedi</option>${Object.entries(CORES).map(([k,v])=>`<option value="${k}" ${d.core===k?'selected':''}>${v[0]}</option>`).join('')}</select></div>`
          : (coreOf(d)?`<p class="sub" style="margin-top:8px">${coreDot(d)} <b>${coreOf(d).n}</b> liften besleniyor</p>`:'')):''}
        ${d.type==='busk'?(editing?socketEditor(d):`<p class="note">Soketler aşağıdaki BUSK kartında.</p>`):''}
        ${editing?`<div class="btnrow">${d.type==='pole'?`<button class="kbtn sm primary" data-act="addBusk">🟩 Bu direğe BUSK tak</button>`:''}${d.type==='busk'?`<button class="kbtn sm" data-act="rmBusk">BUSK'ı çıkar (direk kalsın)</button>`:''}<button class="kbtn sm" data-act="drawFromNode">✏️ Buradan çiz</button><button class="kbtn sm danger" data-act="delNode">Sil</button></div>`:''}</section>`;
    }
  }
  function guideHTML(){
    return `<section class="card"><h2>Nasıl çalışır?</h2><p class="sub">Önce yerleri koy, sonra evleri bağla, en son <b>Kaydet</b>.</p>
      <dl class="kv" style="grid-template-columns:22px 1fr">
      <dt>1</dt><dd style="font-weight:500"><b>Direk koy</b> ya da <b>Direk + BUSK</b> seçip plana ya da uydu fotoğrafına dokun. Var olanları <b>Taşı</b> ile sürükle.</dd>
      <dt>2</dt><dd style="font-weight:500"><b>Sürükle bağla</b>: evi basılı tut, BUSK'ın üstüne bırak. Ev ilk boş sokete yazılır.</dd>
      <dt>3</dt><dd style="font-weight:500">Omurga: soldan <b>Omurga</b>'yı seç, menholü direğe, direği BUSK'a sürükle.</dd>
      <dt>4</dt><dd style="font-weight:500">BUSK'a dokun: 8 soketin hangi kapıya gittiğini düzenle.</dd>
      <dt>5</dt><dd style="font-weight:500">Uyduda numaralar çatılara tam oturmuyorsa <b>Evleri hizala</b> ile düzelt.</dd></dl></section>`;
  }
  function socketEditor(d){
    const P = portsOf(d), hs = buskHouses(d), taken = u => { const s = socketOfUnit(u); return s && s.busk.id!==d.id ? s.busk.label : ''; };
    const opts = cur => `<option value="">Boş</option>` + allUnits().map(u=>{ const t = taken(u);
      return `<option value="${u}" ${cur!=null&&String(cur)===u?'selected':''}>Kapı ${u}${hs.includes(unitHouse(u))?' ●':''}${t?` (${esc(t)})`:''}</option>`; }).join('');
    return `<div class="field" style="margin-bottom:-4px"><span>SOKETLER · ${usedSockets(d)}/${SOCKETS} dolu</span></div><div class="sockets">${Array.from({length:SOCKETS},(_,i)=>{ const k=i+1, u=P[k]||{}, used=u.house||u.note;
      return `<div class="sock ${used?'used':''}"><span class="sn">${k}</span><select data-sock="${k}">${opts(u.house)}</select><input data-socknote="${k}" value="${esc(u.note||'')}" placeholder="Adres / not"></div>`; }).join('')}</div>
      <p class="note">● bu BUSK'a kabloyla bağlı ev. Ev BUSK'a sürüklenince ilk boş sokete kendiliğinden yazılır.</p>`;
  }
  function renderHint(){
    const h = $('hint'); let html = '';
    if (!editing) html = 'Düzenlemek için giriş yap.';
    else if (mode==='draw') html = !draft ? `<span><b>Noktalı çiz:</b> başlangıç için bir eve, BUSK'a ya da direğe dokun.</span>`
      : `<span>Yol boyunca dokun. <b>Başka evin çatısına koyduğun nokta çatı atlaması olur.</b> BUSK/direğe dokununca biter; evde bitirmek için son noktayı eve koy, <b>Bitir</b>.</span><button class="kbtn primary" data-act="finish">✓ Bitir</button><button class="kbtn" data-act="undoPt">Son noktayı sil</button><button class="kbtn" data-act="cancel">Vazgeç</button>`;
    else if (mode==='connect') html = `<span><b>Sürükle bağla:</b> evi basılı tut → BUSK'a ya da direğe bırak. Menholü direğe sürüklersen omurga olur. Kabloyu seçip turuncu noktaları sürükleyerek yolunu düzeltebilirsin.</span>`;
    else if (mode==='move') html = `<span><b>Taşı:</b> direk, BUSK ve menholü sürükleyerek yerine koy. Boş yeri sürüklersen plan kayar.</span>`;
    else if (mode==='calib') html = view==='photo' ? `<span><b>Evleri hizala:</b> numaraları uydu fotoğrafında doğru çatının ortasına sürükle. Taşınanlar turuncu olur; her şey ona göre yeniden oturur.</span><button class="kbtn" data-act="resetCalib">Varsayılana dön</button>`
      : `<span>Hizalama uydu görünümünde yapılır.</span><button class="kbtn primary" data-act="toPhoto">Uyduya geç</button>`;
    else html = `<span>Yeni <b>${NODE_NAME[mode]}</b> için plana dokun.</span><button class="kbtn" data-act="toConnect">Bitti</button>`;
    h.innerHTML = html;
  }
  function renderTools(){
    document.querySelectorAll('[data-mode]').forEach(b=>b.classList.toggle('on', b.dataset.mode===mode));
    document.querySelectorAll('[data-type]').forEach(b=>b.classList.toggle('on', b.dataset.type===ctype));
    $('undo').disabled = !hist.length; $('redo').disabled = !future.length; $('saveBtn').disabled = !dirty || !editing;
    $('saveState').textContent = !editing ? '' : dirty ? '● Kaydedilmemiş değişiklik' : 'Kayıtlı';
    $('saveState').classList.toggle('dirty', dirty);
  }

  // ---------- değişiklik / geri al ----------
  const saveDraft = () => store.set('yf_net_draft', JSON.stringify({at:Date.now(), net:NET}));
  function mut(fn){ hist.push(JSON.stringify(NET)); if (hist.length>200) hist.shift(); future.length = 0; fn(); dirty = true; saveDraft(); render(); }
  function undo(){ if (!hist.length) return; future.push(JSON.stringify(NET)); NET = JSON.parse(hist.pop()); dirty = true; render(); }
  function redo(){ if (!future.length) return; hist.push(JSON.stringify(NET)); NET = JSON.parse(future.pop()); dirty = true; render(); }

  // ---------- kablo ----------
  const refPoint = (ref, at) => { if (ref[0]==='h'){ const n=+ref.slice(1), c = at && houseAt(at.x,at.y)===n ? at : houseCenter(n); return {x:R1(c.x), y:R1(c.y), ref}; } const d=node(ref); return {x:d.x, y:d.y, ref}; };
  function connect(from, to, pa, pb){
    if (from[0]==='h' && to[0]==='h'){ toast('İki ev birbirine bağlanmaz; evi bir BUSK ya da direğe bırak. Çatı atlaması için kablo noktasını çatıya sürükle.'); render(); return; }
    const hasHouse = from[0]==='h' || to[0]==='h';
    const type = hasHouse ? (ctype==='omurga' ? 'drop' : ctype) : (ctype==='drop' ? 'omurga' : ctype);
    const c = {id:uid('K'), type, pts:[refPoint(from,pa), refPoint(to,pb)], note:''};
    let msg = '';
    mut(()=>{ NET.cables.push(c);
      const n = hasHouse ? +(from[0]==='h' ? from : to).slice(1) : 0, other = node(from[0]==='h' ? to : from);
      const bk = other ? buskFrom(other.id) : null;
      if (n && bk){ const ks = autoSocket(bk, n); msg = ks.length ? `Kapı ${n} → ${bk.label}, ${ks.join(' ve ')}. soket` : `Kapı ${n} → ${bk.label}${socketOf(n)?'':' (soketler dolu)'}`; }
      else msg = n ? `Kapı ${n} kablosu eklendi` : `${CABLE[type].l} eklendi`;
      sel = {kind:'cable', id:c.id}; });
    toast(msg + '.', true);
  }
  function pointFor(p, target){ const nid = target?.closest?.('[data-node]')?.dataset.node; if (nid){ const d=node(nid); return {x:d.x, y:d.y, ref:nid}; } return {x:R1(p.x), y:R1(p.y)}; }
  function addDraftPoint(p, target){
    const pt = pointFor(p, target);
    if (!draft){ draft = {type:ctype, pts:[pt]}; render(); return; }
    const last = pos(draft.pts[draft.pts.length-1]); if (Math.hypot(last.x-pos(pt).x, last.y-pos(pt).y) < 3) return;
    const startRef = draft.pts[0].ref, hn = target?.closest?.('[data-house]')?.dataset.house;
    if (!pt.ref && hn && startRef && startRef[0]!=='h'){ const c = refPoint('h'+hn, pt); draft.pts.push(c); return finishDraft(); }   // BUSK/direkten başlayan kablo dokunulan evde biter
    draft.pts.push(pt); if (pt.ref) return finishDraft(); render();
  }
  function finishDraft(){
    if (!draft) return; if (draft.pts.length < 2){ toast('Kablo için en az iki nokta gerekli.'); return; }
    const pts = draft.pts.map(p=>({...p}));
    [0, pts.length-1].forEach(i=>{ const p=pts[i]; if (!p.ref){ const n=houseAt(p.x,p.y); if (n) p.ref='h'+n; } });
    const c = {id:uid('K'), type:draft.type, pts, note:''}; draft = null; hover = null;
    mut(()=>{ NET.cables.push(c); tidyCable(c); sel = {kind:'cable', id:c.id}; });
    const info = cableInfo(c); toast(info.house ? `Kapı ${info.house} kablosu eklendi${info.jumps.length?` · çatı atlama: ${info.jumps.map(j=>'Kapı '+j).join(', ')}`:''}.` : 'Kablo eklendi.', true);
  }

  // ---------- fare / dokunmatik ----------
  const toSvg = e => { const pt = svg.createSVGPoint(); pt.x=e.clientX; pt.y=e.clientY; return pt.matrixTransform(svg.getScreenCTM().inverse()); };
  const toPlan = e => U(toSvg(e));
  function targetAt(cx, cy){
    const els = document.elementsFromPoint(cx, cy).filter(el=>svg.contains(el));
    for (const el of els){ const nid = el.closest('[data-node]')?.dataset.node; if (nid) return nid; }
    for (const el of els){ const hn = el.closest('[data-house]')?.dataset.house; if (hn) return 'h'+hn; }
    return null;
  }
  const ptrs = new Map(); let drag = null, pinch = null;
  svg.addEventListener('pointerdown', e=>{
    svg.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, {x:e.clientX, y:e.clientY});
    if (ptrs.size===2){ const [a,b]=[...ptrs.values()]; pinch = {d:Math.hypot(a.x-b.x,a.y-b.y), w:vbs[view].w}; drag = null; hoverT = null; if (mode!=='draw') draft = null; return; }
    const t = e.target, p = toPlan(e);
    drag = {sx:e.clientX, sy:e.clientY, moved:false, target:t, p0:p, vb0:{...vbs[view]}, kind:'pan'};
    if (!editing) return;
    const hd = t.closest('[data-handle]')?.dataset.handle, nid = t.closest('[data-node]')?.dataset.node, pin = t.closest('[data-pin]')?.dataset.pin;
    if (mode==='calib' && pin){ drag.kind='pin'; drag.pin=+pin; }
    else if (hd && (mode==='move'||mode==='connect')){ const [cid,i]=hd.split(':'); drag.kind='handle'; drag.cid=cid; drag.i=+i; }
    else if (mode==='move' && nid){ drag.kind='node'; drag.nid=nid; }
    else if (mode==='connect'){ const f = targetAt(e.clientX, e.clientY); if (f){ drag.kind='connect'; drag.from = f; } }
  });
  svg.addEventListener('pointermove', e=>{
    if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, {x:e.clientX, y:e.clientY});
    if (pinch && ptrs.size===2){ const [a,b]=[...ptrs.values()], d=Math.hypot(a.x-b.x,a.y-b.y);
      zoomAt(toSvg({clientX:(a.x+b.x)/2, clientY:(a.y+b.y)/2}), pinch.w*(pinch.d/d)/vbs[view].w); return; }
    if (!drag){ if (draft && mode==='draw'){ hover = pointFor(toPlan(e), e.target); delete hover.ref; drawSvg(); } return; }
    if (!drag.moved && Math.hypot(e.clientX-drag.sx, e.clientY-drag.sy) < 6) return;
    if (!drag.moved){ drag.moved = true; if (['node','handle','pin'].includes(drag.kind)){ hist.push(JSON.stringify(NET)); future.length=0; } else if (drag.kind==='pan') svg.classList.add('panning'); }
    if (drag.kind==='pan'){ const sc = svg.getScreenCTM().a, vb = vbs[view]; vb.x = drag.vb0.x - (e.clientX-drag.sx)/sc; vb.y = drag.vb0.y - (e.clientY-drag.sy)/sc; svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`); return; }
    const p = toPlan(e);
    if (drag.kind==='connect'){ const tg = targetAt(e.clientX, e.clientY); hoverT = tg && tg!==drag.from ? tg : null;
      draft = {type:ctype, pts:[refPoint(drag.from, drag.p0)]}; hover = hoverT ? refPoint(hoverT, p) : {x:p.x, y:p.y}; drawSvg(); return; }
    if (drag.kind==='pin'){ const q = toSvg(e); NET.calib ||= {}; NET.calib[drag.pin] = [R1(q.x/PK), R1(q.y/PK)]; }
    if (drag.kind==='node'){ const d=node(drag.nid); d.x=Math.round(p.x); d.y=Math.round(p.y); }
    if (drag.kind==='handle'){ const c=NET.cables.find(x=>x.id===drag.cid), pt=c.pts[drag.i]; pt.x=R1(p.x); pt.y=R1(p.y); if (pt.ref && pt.ref[0]==='h') delete pt.ref; }
    dirty = true; drawSvg();
  });
  const up = e=>{
    ptrs.delete(e.pointerId); if (ptrs.size<2) pinch = null;
    svg.classList.remove('panning');
    if (!drag) return; const d = drag; drag = null;
    if (d.kind==='connect'){
      const tg = d.moved ? targetAt(e.clientX, e.clientY) : null; draft = null; hover = null; hoverT = null;
      if (!d.moved) return tap(d.p0, d.target);
      if (tg && tg!==d.from) connect(d.from, tg, d.p0, toPlan(e)); else { render(); toast("Kabloyu bir BUSK'ın, direğin, menholün ya da evin üstüne bırak."); }
      return;
    }
    if (d.moved){
      if (d.kind==='handle'){ const c=NET.cables.find(x=>x.id===d.cid), pt=c.pts[d.i];
        if ((d.i===0||d.i===c.pts.length-1) && !pt.ref){ const tg = targetAt(e.clientX, e.clientY);
          if (tg && tg[0]!=='h'){ const nd=node(tg); pt.ref=tg; pt.x=nd.x; pt.y=nd.y; } else { const n=houseAt(pt.x,pt.y); if (n) pt.ref='h'+n; }
          tidyCable(c); toast(cableInfo(c).house ? `Kapı ${cableInfo(c).house} bağlandı.` : 'Uç bağlandı.', true); } }
      if (d.kind!=='pan'){ saveDraft(); render(); }
      return;
    }
    tap(d.p0, d.target);
  };
  svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up);
  const distSeg = (p,a,b) => { const dx=b.x-a.x, dy=b.y-a.y, L=dx*dx+dy*dy||1, t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/L)); return Math.hypot(p.x-a.x-t*dx, p.y-a.y-t*dy); };
  svg.addEventListener('dblclick', e=>{
    if (!editing) return; const p = toPlan(e);
    if (mode==='draw' && draft) return finishDraft();
    if (mode!=='move' && mode!=='connect') return;
    const hd = e.target.closest('[data-handle]')?.dataset.handle;
    if (hd){ const [cid,i]=hd.split(':'), c=NET.cables.find(x=>x.id===cid); if (+i>0 && +i<c.pts.length-1) mut(()=>{ c.pts.splice(+i,1); }); else toast('Başlangıç ve bitiş noktası silinemez; gerekirse kabloyu sil.'); return; }
    const cid = e.target.closest('[data-cable]')?.dataset.cable;
    if (cid && sel?.kind==='cable' && sel.id===cid){ const c=NET.cables.find(x=>x.id===cid); let best=1, bd=Infinity;
      for (let i=1;i<c.pts.length;i++){ const dd=distSeg(p,pos(c.pts[i-1]),pos(c.pts[i])); if (dd<bd){bd=dd;best=i;} }
      mut(()=>{ c.pts.splice(best,0,{x:R1(p.x), y:R1(p.y)}); }); toast('Nokta eklendi. Turuncu noktayı atlanan evin çatısına sürükle.', true); }
  });
  function tap(p, t){
    if (editing && mode==='draw') return addDraftPoint(p, t);
    if (editing && ['pole','busk','splice','menhol'].includes(mode)){
      const pre = {pole:'D', busk:'B', splice:'E', menhol:'M'}[mode], id = uid(pre), cnt = NET.nodes.filter(d=>d.type===mode).length + 1;
      const label = {busk:`BUSK-${cnt}`, pole:`Direk-${NET.nodes.filter(d=>d.type==='pole'||d.type==='busk').length+1}`, splice:`Ek-${cnt}`, menhol:cnt>1?`Menhol-${cnt}`:'Site giriş menholü'}[mode];
      mut(()=>{ NET.nodes.push({id, type:mode, x:Math.round(p.x), y:Math.round(p.y), label, ...(mode==='busk'?{ports:{}}:{})}); sel = {kind:'node', id}; });
      return;
    }
    const nid = t.closest('[data-node]')?.dataset.node, cid = t.closest('[data-cable]')?.dataset.cable, hn = t.closest('[data-house]')?.dataset.house;
    select(nid ? {kind:'node', id:nid} : cid ? {kind:'cable', id:cid} : hn ? {kind:'house', n:+hn} : null);
  }
  function select(s, zoomTo){
    sel = s; render();
    renderFocusChip();
    if (s && zoomTo) zoomToSel();
    if (s && window.innerWidth<=1180 && $('detail').firstElementChild) $('detail').scrollIntoView({behavior:'smooth', block:'nearest'});
  }
  function renderFocusChip(){
    const fc = $('focusChip'); if (!fc) return;
    if (!sel){ fc.hidden = true; return; }
    const txt = sel.kind==='house' ? `Kapı ${sel.n} gösteriliyor` : sel.kind==='node' ? `${esc(node(sel.id)?.label||'')} gösteriliyor` : 'Kablo gösteriliyor';
    fc.hidden = false; fc.innerHTML = `<div class="chip-focus">${txt}<button type="button" data-close aria-label="Kapat">×</button></div>`;
  }
  function zoomToSel(){
    const FS = focusSet(); if (!FS) return; const pts = [];
    FS.H.forEach(n=>houseCorners(n).forEach(p=>pts.push(V(p)))); FS.N.forEach(id=>{ const d=node(id); if (d) pts.push(V(d)); });
    FS.C.forEach(id=>{ const c=NET.cables.find(x=>x.id===id); c && c.pts.forEach(p=>pts.push(V(pos(p)))); });
    if (!pts.length) return;
    const x0=Math.min(...pts.map(p=>p.x)), x1=Math.max(...pts.map(p=>p.x)), y0=Math.min(...pts.map(p=>p.y)), y1=Math.max(...pts.map(p=>p.y));
    const pad = 120, F0 = FULL[view], r = svg.getBoundingClientRect(), asp = (r.width/r.height) || 1;
    let w = Math.max(x1-x0+pad*2, 420), h = Math.max(y1-y0+pad*2, 420); if (w/h < asp) w = h*asp; else h = w/asp;
    vbs[view] = (w > F0.w*1.1 && h > F0.h*1.1) ? {...F0} : {x:(x0+x1)/2-w/2, y:(y0+y1)/2-h/2, w, h};
    drawSvg();
  }

  // ---------- yakınlaştırma ----------
  function zoomAt(c, k){ const vb = vbs[view], F0 = FULL[view], nw = Math.max(140, Math.min(F0.w*2.5, vb.w*k)), f = nw/vb.w; vbs[view] = {x:c.x-(c.x-vb.x)*f, y:c.y-(c.y-vb.y)*f, w:nw, h:vb.h*f}; drawSvg(); }
  const center = () => { const vb = vbs[view]; return {x:vb.x+vb.w/2, y:vb.y+vb.h/2}; };
  svg.addEventListener('wheel', e=>{ e.preventDefault(); zoomAt(toSvg(e), Math.exp(e.deltaY*0.0015)); }, {passive:false});
  $('zin').onclick = () => zoomAt(center(), 1/1.35);
  $('zout').onclick = () => zoomAt(center(), 1.35);
  $('zfit').onclick = () => { vbs[view] = {...FULL[view]}; drawSvg(); };

  // ---------- düğmeler ----------
  document.addEventListener('click', e=>{
    const b = e.target.closest('[data-view],[data-mode],[data-type],[data-act],[data-close],[data-pick],[data-busk]'); if (!b) return;
    if (b.dataset.view){ view = b.dataset.view; store.set('yf_view', view); hoverT = null; render(); if (sel && PAGE==='view') zoomToSel(); return; }
    if (b.dataset.mode){ mode = b.dataset.mode; draft = null; hover = null; if (mode==='calib' && view!=='photo'){ view='photo'; store.set('yf_view', view); } render(); return; }
    if (b.dataset.type){ ctype = b.dataset.type; if (draft) draft.type = ctype; render(); return; }
    if (b.dataset.close!==undefined){ select(null); return; }
    if (b.dataset.pick){ e.stopPropagation(); select({kind:'house', n:+b.dataset.pick}, true); return; }
    if (b.dataset.busk){ select({kind:'node', id:b.dataset.busk}, true); return; }
    const a = b.dataset.act;
    if (a==='finish') finishDraft();
    else if (a==='cancel'){ draft=null; hover=null; render(); }
    else if (a==='undoPt'){ if (draft){ draft.pts.pop(); if (!draft.pts.length) draft=null; render(); } }
    else if (a==='toConnect'){ mode='connect'; render(); }
    else if (a==='toPhoto'){ view='photo'; store.set('yf_view', view); render(); }
    else if (a==='resetCalib'){ if (confirm('Ev hizalaması varsayılana dönsün mü?')) mut(()=>{ NET.calib = {}; }); }
    else if (a==='autoSock' && sel?.kind==='house'){ const n=sel.n, bk=houseInfo(n).busk; mut(()=>{ if (!autoSocket(bk,n).length) toast(`${bk.label} soketleri dolu.`); }); }
    else if (a==='drawFrom' && sel?.kind==='house'){ const c=houseCenter(sel.n); mode='draw'; ctype='drop'; draft={type:'drop', pts:[{x:R1(c.x), y:R1(c.y), ref:'h'+sel.n}]}; render(); }
    else if (a==='drawFromNode' && sel?.kind==='node'){ const d=node(sel.id); mode='draw'; draft={type:ctype, pts:[{x:d.x, y:d.y, ref:d.id}]}; render(); }
    else if (a==='delCable' && sel?.kind==='cable'){ const id=sel.id; sel=null; mut(()=>{ NET.cables = NET.cables.filter(c=>c.id!==id); }); }
    else if (a==='addBusk' && sel?.kind==='node'){ const d=node(sel.id); mut(()=>{ d.type='busk'; d.ports ||= {}; d.pole = d.label; d.label = `BUSK-${busks().length}`; }); }
    else if (a==='rmBusk' && sel?.kind==='node'){ const d=node(sel.id); if (usedSockets(d) && !confirm(`${d.label} içindeki soket kayıtları silinecek. Devam edilsin mi?`)) return;
      mut(()=>{ d.type='pole'; delete d.ports; d.label = d.pole || `Direk (${d.label})`; delete d.pole; }); }
    else if (a==='delNode' && sel?.kind==='node'){ const id=sel.id, d=node(id); if (!confirm(`${d.label} silinsin mi? Bağlı kablolar kalır, ucu boşta kalır.`)) return; sel=null;
      mut(()=>{ NET.cables.forEach(c=>c.pts.forEach(p=>{ if (p.ref===id){ p.x=d.x; p.y=d.y; delete p.ref; } })); NET.nodes = NET.nodes.filter(x=>x.id!==id); }); }
  });
  document.addEventListener('change', e=>{
    if (!editing || !sel) return; const id = e.target.id, v = (e.target.value||'').trim();
    if (sel.kind==='house' && e.target.dataset.net){ const n=sel.n, u=e.target.dataset.net, on=e.target.checked;
      mut(()=>{ const r = {...hrec(n)}; const set = new Set((r.net||[]).map(String)); on ? set.add(u) : set.delete(u); if (set.size) r.net=[...set]; else delete r.net; if (Object.keys(r).length) NET.houses[n]=r; else delete NET.houses[n]; }); return; }
    if (sel.kind==='house' && id==='fSplit'){ const n=sel.n, on=e.target.checked; mut(()=>setSplit(n, on)); return; }
    if (sel.kind==='house' && (id==='fTT'||id==='fNote')){ const n=sel.n;
      mut(()=>{ const r = {...hrec(n)}; r[id==='fTT'?'tt':'note'] = v; Object.keys(r).forEach(k=>{ if(!r[k]) delete r[k]; }); if (Object.keys(r).length) NET.houses[n]=r; else delete NET.houses[n]; }); return; }
    if (sel.kind==='cable'){ const c=NET.cables.find(x=>x.id===sel.id); if (id==='fType') mut(()=>{ c.type=v; }); if (id==='fCNote') mut(()=>{ c.note=v; }); return; }
    if (sel.kind!=='node') return; const d = node(sel.id);
    const sk = e.target.dataset.sock, skn = e.target.dataset.socknote;
    if (sk || skn){ const k = sk || skn;
      if (sk && v){ const o = socketOfUnit(v); if (o && !(o.busk.id===d.id && o.k===+k) && !confirm(`Kapı ${v} şu an ${o.busk.label} ${o.k}. sokette. Buraya taşınsın mı?`)){ render(); return; } }
      mut(()=>{ d.ports ||= {}; const cur = {...(d.ports[k]||{})};
        if (sk){ if (v){ const o = socketOfUnit(v); if (o){ delete o.busk.ports[o.k].house; if (!o.busk.ports[o.k].note) delete o.busk.ports[o.k]; } cur.house = unitVal(v); } else delete cur.house; }
        else { if (v) cur.note = v; else delete cur.note; }
        if (cur.house || cur.note) d.ports[k] = cur; else delete d.ports[k]; });
      return; }
    if (id==='fLabel' && v) mut(()=>{ d.label=v; });
    if (id==='fCore') mut(()=>{ if (v) d.core=v; else delete d.core; });
  });
  if (PAGE==='edit'){ $('undo').onclick = undo; $('redo').onclick = redo; }
  document.addEventListener('keydown', e=>{
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
    if (e.key==='Escape'){ draft=null; hover=null; if (mode==='draw') mode='connect'; select(null); return; }
    if (!editing) return;
    if ((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='z'){ e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if ((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='y'){ e.preventDefault(); redo(); }
    else if ((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='s'){ e.preventDefault(); save(); }
    else if (e.key==='Enter' && draft) finishDraft();
    else if ((e.key==='Delete'||e.key==='Backspace') && sel?.kind==='cable'){ const id=sel.id; sel=null; mut(()=>{ NET.cables=NET.cables.filter(c=>c.id!==id); }); }
  });
  window.addEventListener('beforeunload', e=>{ if (dirty){ e.preventDefault(); e.returnValue=''; } });

  // ---------- veri ----------
  function toast(msg, ok){ const t=$('toast'); t.textContent=msg; t.className = ok?'ok':''; t.hidden=false; clearTimeout(toast.t); toast.t=setTimeout(()=>{t.hidden=true}, ok?3200:6500); }
  function tidyCable(c){   // ev + BUSK/direk uçlu kablo "ev bağlantısı"dır; BUSK'a bağlanan ev boş sokete yazılır
    const a=c.pts[0].ref, b=c.pts[c.pts.length-1].ref, h = [a,b].find(r=>r&&r[0]==='h'), o = [a,b].find(r=>r&&r[0]!=='h');
    if (h && c.type==='omurga') c.type = 'drop';
    if (h && o){ const bk = buskFrom(o); if (bk) autoSocket(bk, +h.slice(1)); }
  }
  function setSplit(n, on){
    NET.split ||= {};
    const sk = socketsOf(n);
    if (on){ if (NET.houses[n]?.net) NET.houses[n].net = NET.houses[n].net.map(String).includes(String(n)) ? [n+'A'] : []; NET.split[n] = 1; sk.forEach(x=>{ if (x.u===String(n)) x.busk.ports[x.k].house = n+'A'; }); const bk = sk[0]?.busk || houseInfo(n).busk; if (bk) autoSocket(bk, n); }
    else { if (NET.houses[n]?.net) NET.houses[n].net = NET.houses[n].net.map(String).filter(u=>u===n+'A').map(()=>String(n));
      delete NET.split[n]; let first = true; sk.forEach(x=>{ if (first){ x.busk.ports[x.k].house = n; first = false; } else { delete x.busk.ports[x.k].house; if (!x.busk.ports[x.k].note) delete x.busk.ports[x.k]; } }); }
  }
  function migrate(n){
    n.nodes ||= []; n.cables ||= []; n.houses ||= {}; n.calib ||= {}; n.scale ||= 8;
    const old = (n.v||1) < 2;
    if (old){
      // v1: BUSK'lar evlere çok yakındı (x=742) → 800'e; giriş noktası menhole dönüşür (sol alttan 40 m sağ, 30 m aşağı)
      n.nodes.forEach(d=>{ if ((d.type==='busk'||d.type==='pole'||d.type==='splice') && d.x>=736 && d.x<=752) d.x = 800; if (d.type==='entry'){ d.type='menhol'; d.label='Site giriş menholü'; d.x=430; d.y=1504; } });
    }
    // BUSK'ın üstüne konmuş ek noktaları BUSK'la birleşir
    n.nodes.filter(d=>d.type==='splice').forEach(sp=>{ const bk = n.nodes.find(d=>d.type==='busk' && Math.hypot(d.x-sp.x, d.y-sp.y) < 16);
      if (bk){ n.cables.forEach(c=>c.pts.forEach(p=>{ if (p.ref===sp.id){ p.ref=bk.id; p.x=bk.x; p.y=bk.y; } })); n.nodes = n.nodes.filter(d=>d!==sp); } });
    n.cables.forEach(c=>c.pts.forEach(p=>{ if (p.ref && p.ref[0]!=='h'){ const d=n.nodes.find(x=>x.id===p.ref); if (d){ p.x=d.x; p.y=d.y; } } }));
    if (!n.nodes.some(d=>d.type==='menhol')) n.nodes.push({id:'M1', type:'menhol', x:430, y:1504, label:'Site giriş menholü'});
    n.nodes.forEach(d=>{ if (d.type==='busk') d.ports ||= {}; });
    Object.values(n.houses).forEach(h=>{ delete h.port; if (h.tt && LEGACY[h.tt]) h.tt = LEGACY[h.tt]; });
    if ((n.v||1) < 3){
      // BUSK'lar aşağıdan yukarıya 1-2-3-4; lifler: 1 kırmızı, 2 sarı, 3 yeşil, 4 mavi
      const order = ['kirmizi','sari','yesil','mavi'];
      n.nodes.filter(d=>d.type==='busk').sort((a,b)=>b.y-a.y).forEach((d,i)=>{ if (/^BUSK-\d+$/.test(d.label)) d.label = `BUSK-${i+1}`; if (!d.core && order[i]) d.core = order[i]; });
    }
    const v4 = (n.v||1) < 4;
    n.v = 4; const keep = NET; NET = n;
    if (old) n.cables.forEach(tidyCable);
    if (v4){ n.split ||= {}; [8,26].forEach(h=>{ if (!n.split[h]) setSplit(h, true); }); }   // 8 ve 26: ikiye bölünmüş evler
    NET = keep; return n;
  }
  function applyData(d){
    DATA = d; NET = migrate(d?.public?.network ? JSON.parse(JSON.stringify(d.public.network)) : DEFAULT_NET());
    if ($('updated')) $('updated').textContent = NET.updated ? fmtDate(NET.updated) : 'henüz kaydedilmedi';
  }
  async function loadPublic(){
    try { const r = await fetch(`${API}?ref=${BRANCH}&t=${Date.now()}`, {headers:{Accept:'application/vnd.github.raw+json'}, cache:'no-store'}); if (!r.ok) throw 0; return await r.json(); }
    catch { const r = await fetch(`./data.json?t=${Date.now()}`, {cache:'no-store'}); return await r.json(); }
  }
  async function ghGet(){
    const r = await fetch(`${API}?ref=${BRANCH}&t=${Date.now()}`, {headers:{Authorization:'Bearer '+TOKEN, Accept:'application/vnd.github+json'}, cache:'no-store'});
    if (r.status===401) throw {code:'token'}; if (!r.ok) throw {code:'net'};
    const j = await r.json(); return {sha:j.sha, data:JSON.parse(td.decode(b64d(j.content)))};
  }
  async function save(){
    if (!dirty || !editing) return;
    $('saveBtn').disabled = true; $('saveState').textContent = 'Kaydediliyor…';
    for (let attempt=0; attempt<3; attempt++){
      try {
        const {sha, data} = await ghGet();        // en güncel hâl alınır, sadece kablo planı değiştirilir
        data.public ||= {}; NET.updated = new Date().toISOString(); data.public.network = NET;
        const r = await fetch(API, {method:'PUT', headers:{Authorization:'Bearer '+TOKEN, Accept:'application/vnd.github+json', 'Content-Type':'application/json'},
          body: JSON.stringify({message:'Kablo planı güncellendi', content:b64e(te.encode(JSON.stringify(data,null,1)+'\n')), sha, branch:BRANCH})});
        if (r.status===409 || r.status===422) continue;
        if (r.status===401) throw {code:'token'}; if (r.status===403||r.status===404) throw {code:'access'}; if (!r.ok) throw {code:'net'};
        DATA = data; dirty = false; store.del('yf_net_draft');
        toast('Kaydedildi. Türk Telekom linkini açan herkes son hâli görür.', true); renderTools(); return;
      } catch(e){
        toast(e.code==='token' ? 'GitHub anahtarı geçersiz; sayfayı yenileyip yeniden giriş yap.' : e.code==='access' ? 'Bu anahtarın yazma izni yok.' : 'Kaydedilemedi. İnternet bağlantını kontrol et.');
        renderTools(); return;
      }
    }
    toast("Kayıt çakıştı, tekrar Kaydet'e bas."); renderTools();
  }
  async function startEdit(tok){
    try { const r = await fetch(`https://api.github.com/repos/${REPO}`, {headers:{Authorization:'Bearer '+tok, Accept:'application/vnd.github+json'}});
      if (!r.ok) throw 0; const j = await r.json(); if (!j.permissions?.push){ toast('Bu anahtarın yazma izni yok.'); return false; } }
    catch { toast('GitHub anahtarı doğrulanamadı.'); return false; }
    TOKEN = tok; store.set('yf_token', tok);
    try { const {data} = await ghGet(); applyData(data); } catch {}
    const dr = store.get('yf_net_draft');
    if (dr){ try { const j = JSON.parse(dr), savedAt = NET.updated ? Date.parse(NET.updated) : 0;
      if (j.at > savedAt && JSON.stringify(migrate(j.net)) !== JSON.stringify(NET) && confirm('Bu cihazda kaydedilmemiş bir çizim var. Geri yüklensin mi?')){ hist.push(JSON.stringify(NET)); NET = migrate(j.net); dirty = true; }
      else store.del('yf_net_draft'); } catch {} }
    editing = true; render(); return true;
  }

  // ---------- çıktı ----------
  async function ensurePhotoData(){
    if (photoData) return;
    const b = await (await fetch(PHOTO)).blob();
    photoData = await new Promise(res=>{ const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(b); });
  }
  async function exportPNG(){
    try { if (view==='photo') await ensurePhotoData(); } catch { toast('Uydu fotoğrafı yüklenemedi.'); return; }
    const F0 = FULL[view], S = 1.6, PH = 1500, PW = Math.round(F0.w*PH/F0.h), TW = 660, HEAD = 120;
    const notes = Array.from({length:28},(_,i)=>i+1).filter(n=>hrec(n).note), B = busks();
    const rightH = 60 + 29*24 + 60 + B.length*70 + 40 + 5*24 + (notes.length ? 40 + notes.length*20 : 0);
    const H = HEAD + Math.max(PH, rightH) + 20, W = PW + TW;
    const old = sel; sel = null;
    const markup = `<svg xmlns="http://www.w3.org/2000/svg" width="${PW}" height="${PH}" viewBox="${F0.x} ${F0.y} ${F0.w} ${F0.h}">${planSVG(true)}</svg>`;
    sel = old;
    const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(markup);
    try { await img.decode(); } catch { toast('Resim oluşturulamadı.'); return; }
    const cv = document.createElement('canvas'); cv.width = W*S; cv.height = H*S; const g = cv.getContext('2d'); g.scale(S,S);
    g.fillStyle = '#fff'; g.fillRect(0,0,W,H);
    g.fillStyle = '#0f172a'; g.font = '800 30px Arial'; g.fillText('Yener Sitesi — Fiber Saha Planı', 28, 50);
    g.fillStyle = '#5b6577'; g.font = '15px Arial'; g.fillText(`Türk Telekom · ${view==='photo'?'uydu görünümü':'şema'} · ${new Date().toLocaleDateString('tr-TR')} · kablo uzunlukları yaklaşıktır`, 28, 80);
    g.drawImage(img, 0, HEAD, PW, PH);
    let y = HEAD + 30; const x0 = PW + 16, sec = t => { g.fillStyle = '#315bce'; g.font = '700 13px Arial'; g.fillText(t, x0, y); };
    sec('BAĞLANTI LİSTESİ'); y += 26;
    const cols = [0, 50, 200, 340, 545]; g.fillStyle = '#98a2b3'; g.font = '700 11px Arial'; ['KAPI','DURUM','BUSK / SOKET','ÇATI ATLAMA','KABLO'].forEach((h,i)=>g.fillText(h, x0+cols[i], y)); y += 10;
    for (let n=1;n<=28;n++){
      const hi = houseInfo(n), t = TT[ttOf(n)];
      g.strokeStyle = '#eef1f6'; g.beginPath(); g.moveTo(x0, y); g.lineTo(x0+TW-36, y); g.stroke(); y += 24;
      g.fillStyle = '#0f172a'; g.font = '700 14px Arial'; g.fillText(String(n) + (NET.split?.[n]?' A/B':''), x0, y-6);
      g.fillStyle = t.c; g.beginPath(); g.arc(x0+cols[1]+6, y-11, 6, 0, 7); g.fill();
      g.fillStyle = '#0f172a'; g.font = '12px Arial'; g.fillText(({none:'Bağlantı yok', wait:'Bağlı · int. bekliyor', on:'Bağlı · internet açık', part:'Bağlı · kısmen açık'})[netState(n)], x0+cols[1]+18, y-6);
      g.fillText(hi.busk ? hi.busk.label + (hi.sockets.length ? ' · '+sockText(hi.sockets,n) : '') : '—', x0+cols[2], y-6);
      g.fillStyle = hi.jumps.length ? '#a35a00' : '#98a2b3'; g.fillText(hi.jumps.length ? hi.jumps.map(j=>'Kapı '+j).join(', ') : '—', x0+cols[3], y-6);
      g.fillStyle = '#0f172a'; g.fillText(hi.len ? `~${Math.round(hi.len)} m` : '—', x0+cols[4], y-6);
    }
    y += 40; sec('BUSK SOKETLERİ'); y += 6;
    B.forEach(d=>{ y += 24; g.fillStyle = '#0f766e'; g.font = '700 14px Arial'; const cr = coreOf(d); g.fillText(`${d.label}  ·  ${cr?cr.n+' lif  ·  ':''}${usedSockets(d)}/${SOCKETS} dolu`, x0, y);
      for (let k=1;k<=SOCKETS;k++){ const u = portsOf(d)[k] || {}, cx = x0 + ((k-1)%4)*156, cy = y + 23 + Math.floor((k-1)/4)*21, f = u.house||u.note;
        g.fillStyle = f ? '#0f766e' : '#cbd3df'; g.fillRect(cx, cy-13, 18, 15); g.fillStyle = '#fff'; g.font = '700 10px Arial'; g.fillText(String(k), cx+6, cy-2);
        g.fillStyle = f ? '#0f172a' : '#98a2b3'; g.font = '12.5px Arial'; g.fillText((u.house ? 'Kapı '+u.house+(u.note?' · '+u.note:'') : (u.note||'boş')).slice(0,20), cx+24, cy); }
      y += 46; });
    y += 24; sec('İŞARETLER'); y += 22;
    const leg = [['#2f9e62','box','BUSK\'a bağlı (satışa hazır)'],['#1d2230','box','Bağlantı yok (satışa hazır değil)'],['#d64545','line','Omurga kablo'],['#315bce','line','Ev bağlantısı'],['#8a5a2b','line','Yer altı / boru'],['#f08c00','dot','Çatıdan atlama'],['#0f766e','box','Direk + BUSK'],['#6b7280','dot','Galvaniz direk'],['#7c3aed','dot','Menhol'],[NET_C,'dot','İnternet açık (TT)']];
    leg.forEach((l,i)=>{ const cx = x0 + (i%2)*310, cy = y + Math.floor(i/2)*24; g.fillStyle = l[0];
      if (l[1]==='line') g.fillRect(cx, cy-8, 22, 5); else if (l[1]==='dot'){ g.beginPath(); g.arc(cx+8, cy-6, 7, 0, 7); g.fill(); } else g.fillRect(cx, cy-13, 18, 14);
      g.fillStyle = '#334155'; g.font = '13px Arial'; g.fillText(l[2], cx+30, cy-1); });
    y += Math.ceil(leg.length/2)*24;
    if (notes.length){ y += 20; sec('NOTLAR'); y += 22; g.font = '13px Arial'; g.fillStyle = '#334155'; notes.forEach(n=>{ g.fillText(`Kapı ${n}: ${hrec(n).note}`.slice(0,82), x0, y); y += 20; }); }
    const a = document.createElement('a'); a.download = `yener-fiber-saha-plani-${view==='photo'?'uydu':'sema'}-${new Date().toISOString().slice(0,10)}.png`; a.href = cv.toDataURL('image/png'); a.click();
  }
  $('pngBtn').onclick = exportPNG;
  if ($('printBtn')) $('printBtn').onclick = () => { const old = {...vbs[view]}; vbs[view] = {...FULL[view]}; select(null); setTimeout(()=>{ window.print(); vbs[view] = old; drawSvg(); }, 80); };

  // ---------- başlat ----------
  (async () => {
    render();
    try { applyData(await loadPublic()); } catch { toast('Veri yüklenemedi; varsayılan plan gösteriliyor.'); }
    render();
    if (PAGE==='edit'){
      $('saveBtn').onclick = save;
      $('loginForm').onsubmit = async e => { e.preventDefault(); if (await startEdit($('tokenIn').value.trim())) $('loginBox').hidden = true; };
      const t = store.get('yf_token');
      if (!(t && await startEdit(t))) $('loginBox').hidden = false;
    } else {
      setInterval(async ()=>{ try { const d = await loadPublic(); if (JSON.stringify(d?.public?.network) !== JSON.stringify(DATA?.public?.network) || JSON.stringify(d?.public?.houses) !== JSON.stringify(DATA?.public?.houses)){ applyData(d); render(); } } catch {} }, 120000);
    }
  })();
})();
