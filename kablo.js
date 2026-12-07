/* Yener Sitesi Fiber — kablo planı (kablo.html).
   Veri: data.json içindeki public.network = {v, scale, nodes:[{id,type,x,y,label}], cables:[{id,type,pts:[{x,y,ref?}],note}], houses:{n:{tt,port,note}}}
   Herkes görüntüler; düzenleme GitHub anahtarıyla yapılır ve sadece public.network kısmı değişir (ev/ödeme kayıtlarına dokunulmaz). */
(() => {
  const REPO = 'HErkanuzun/yener-fiber', FILE = 'data.json', BRANCH = 'main';
  const API = `https://api.github.com/repos/${REPO}/contents/${FILE}`;
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const store = { get:k=>{try{return localStorage.getItem(k)}catch{return null}}, set:(k,v)=>{try{localStorage.setItem(k,v)}catch{}}, del:k=>{try{localStorage.removeItem(k)}catch{}} };
  const te = new TextEncoder(), td = new TextDecoder();
  const b64e = u8 => { let s=''; for (let i=0;i<u8.length;i+=0x8000) s += String.fromCharCode.apply(null, u8.subarray(i,i+0x8000)); return btoa(s); };
  const b64d = s => Uint8Array.from(atob(s.replace(/\s/g,'')), c => c.charCodeAt(0));

  // ---- plan geometrisi (app.js ile aynı) ----
  const BUILDINGS = [{x:545,y:24,w:165,h:96,r:-1.5},{x:110,y:24,w:165,h:96,r:0},{x:327,y:167,w:165,h:96,r:0},{x:545,y:310,w:165,h:96,r:1.5},{x:110,y:310,w:165,h:96,r:-1.5},{x:327,y:453,w:165,h:96,r:-1.5},{x:545,y:596,w:165,h:96,r:0},{x:110,y:596,w:165,h:96,r:1.5},{x:327,y:739,w:165,h:96,r:1.5},{x:545,y:882,w:165,h:96,r:-1.5},{x:110,y:882,w:165,h:96,r:0},{x:327,y:1025,w:165,h:96,r:0},{x:545,y:1168,w:165,h:96,r:1.5},{x:110,y:1168,w:165,h:96,r:-1.5}]
    .sort((a,b)=> a.x-b.x || (a.x===327 ? a.y-b.y : b.y-a.y));
  const FULL = {x:80, y:0, w:930, h:1385};
  const toWorld = (b,lx,ly) => { const a=b.r*Math.PI/180, cx=b.w/2, cy=b.h/2, dx=lx-cx, dy=ly-cy; return {x:b.x+cx+dx*Math.cos(a)-dy*Math.sin(a), y:b.y+cy+dx*Math.sin(a)+dy*Math.cos(a)}; };
  function houseAt(x,y){
    for (let t=0;t<BUILDINGS.length;t++){ const b=BUILDINGS[t], a=-b.r*Math.PI/180, cx=b.x+b.w/2, cy=b.y+b.h/2, dx=x-cx, dy=y-cy;
      const lx = dx*Math.cos(a)-dy*Math.sin(a)+b.w/2, ly = dx*Math.sin(a)+dy*Math.cos(a)+b.h/2;
      if (lx>=0 && lx<=b.w && ly>=0 && ly<=b.h) return t*2 + (lx<b.w/2 ? 1 : 2); }
    return 0;
  }
  const houseCenter = n => { const t=Math.floor((n-1)/2), b=BUILDINGS[t]; return toWorld(b, n%2 ? b.w/4 : b.w*.75, b.h/2); };

  // ---- renkler / etiketler ----
  const TT = {aldi:{l:'Bağlandı, internet aldı', s:'Aldı', c:'#2f9e62', ink:'#fff'}, cekildi:{l:'Kablosu çekildi, hat açılmadı', s:'Kablo çekildi', c:'#3d6fdc', ink:'#fff'},
              bekliyor:{l:'Kablo bekliyor', s:'Bekliyor', c:'#f1c232', ink:'#2a3242'}, almadi:{l:'Almadı', s:'Almadı', c:'#1d2230', ink:'#fff'}, '':{l:'Belirtilmedi', s:'—', c:'#dfe4ec', ink:'#2a3242'}};
  const PART = {no:['Katılmayacak','#1d2230','#fff'], backbone:['Sadece omurga','#d64545','#fff'], full:['Katıldı, ödedi','#2f9e62','#fff'], partial:['Katıldı, kısmi ödeme','#f1c232','#2a3242'], yes:['Katılacak','#3d6fdc','#fff'], pending:['Karar bekliyor','#dfe4ec','#2a3242']};
  const CABLE = {omurga:{l:'Omurga (ADSS)', c:'#d64545', w:5}, drop:{l:'Ev bağlantısı', c:'#315bce', w:3}, yeralti:{l:'Yer altı / boru', c:'#8a5a2b', w:3.5, dash:'9 6'}};
  const NODE_NAME = {busk:'BUSK', pole:'Direk', splice:'Ek noktası', entry:'Site girişi'};

  const DEFAULT_NET = () => ({v:1, scale:8, nodes:[
    {id:'B1', type:'busk', x:800, y:72,   label:'BUSK-1', ports:{}},
    {id:'B2', type:'busk', x:800, y:358,  label:'BUSK-2', ports:{}},
    {id:'B3', type:'busk', x:800, y:644,  label:'BUSK-3', ports:{}},
    {id:'B4', type:'busk', x:800, y:1200, label:'BUSK-4', ports:{}},
    {id:'D5', type:'pole', x:800, y:930,  label:'Direk (22 önü)'},
    {id:'D6', type:'pole', x:668, y:1308, label:'Direk (20 altı)'},
    {id:'G',  type:'entry',x:880, y:1352, label:'Site girişi (TT)'}
  ], cables:[], houses:{}});

  // ---- durum ----
  let DATA = null, NET = DEFAULT_NET(), TOKEN = null, editing = false, dirty = false;
  let mode = 'connect', ctype = 'drop', colorMode = 'tt', sel = null, draft = null, hover = null, hoverT = null;
  let vb = {...FULL};
  const hist = [], future = [];
  const svg = $('plan');

  const pubHouse = n => (DATA?.public?.houses?.[n]) || {};
  const partKey = n => { const h=pubHouse(n), p=h.p||'pending'; return (p==='yes' && (h.pay==='full'||h.pay==='partial')) ? h.pay : p; };
  const hrec = n => NET.houses[n] || {};
  const ttOf = n => hrec(n).tt || (pubHouse(n).p==='no' ? 'almadi' : '');
  const node = id => NET.nodes.find(d=>d.id===id);
  const pos = p => { if (p.ref && p.ref[0]!=='h'){ const d=node(p.ref); if (d) return {x:d.x, y:d.y}; } return {x:p.x, y:p.y}; };
  const segLen = pts => { let s=0; for (let i=1;i<pts.length;i++){ const a=pos(pts[i-1]), b=pos(pts[i]); s+=Math.hypot(b.x-a.x,b.y-a.y); } return s/(NET.scale||8); };
  const uid = p => { let k=1; while (NET.nodes.some(d=>d.id===p+k) || NET.cables.some(c=>c.id===p+k)) k++; return p+k; };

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
    const busk = buskFrom(other) || (other && node(other)?.type==='busk' ? node(other) : null);
    return {house, other, busk, jumps, len:segLen(c.pts)};
  }
  const SOCKETS = 8;
  const portsOf = d => (d && d.ports) || {};
  const usedSockets = d => Object.values(portsOf(d)).filter(p=>p && (p.house || p.note)).length;
  function socketOf(n){ for (const d of NET.nodes){ if (d.type!=='busk') continue; for (const [k,p] of Object.entries(portsOf(d))) if (p && +p.house===n) return {busk:d, k:+k}; } return null; }
  function autoSocket(d, n){
    if (!d || d.type!=='busk' || !n) return 0; d.ports ||= {};
    const ex = Object.entries(d.ports).find(([k,p])=>p && +p.house===n); if (ex) return +ex[0];
    if (socketOf(n)) return 0;
    for (let k=1;k<=SOCKETS;k++) if (!d.ports[k] || !(d.ports[k].house || d.ports[k].note)){ d.ports[k] = {house:n}; return k; }
    return 0;
  }
  function houseInfo(n){
    const cs = NET.cables.filter(c=>c.pts[0].ref==='h'+n || c.pts[c.pts.length-1].ref==='h'+n).map(c=>({c, ...cableInfo(c)}));
    const sk = socketOf(n);
    const jumps = [...new Set(cs.flatMap(x=>x.jumps))], busk = cs.map(x=>x.busk).find(Boolean) || sk?.busk || null;
    return {cables:cs, jumps, busk, socket: sk && (!busk || sk.busk.id===busk.id) ? sk.k : 0, len:cs.reduce((s,x)=>s+x.len,0)};
  }

  // ---- çizim ----
  function roofPath(b){ return `M 8 5 L ${b.w-12} 0 L ${b.w} 14 L ${b.w-5} ${b.h-8} L ${b.w-18} ${b.h} L 0 ${b.h-4} Z`; }
  function houseFill(n){ if (colorMode==='part'){ const p=PART[partKey(n)]; return [p[1],p[2]]; } const t=TT[ttOf(n)]; return [t.c,t.ink]; }
  function planSVG(forExport){
    const selH = sel?.kind==='house' ? sel.n : 0, selC = sel?.kind==='cable' ? sel.id : null, selN = sel?.kind==='node' ? sel.id : null;
    const F = 'font-family="Geist,Arial,Helvetica,sans-serif"';
    let o = `<rect x="-3000" y="-3000" width="8000" height="8000" fill="#fbfaf6"/>`;
    // yol ve giriş
    o += `<path d="M 300 0 L 300 1330 M 520 0 L 520 1330 M 90 1330 L 940 1330" stroke="#ebe7de" stroke-width="26" fill="none" stroke-linecap="round"/>`;
    o += `<path d="M 724 1330 L 940 1330" stroke="#e2dccf" stroke-width="30" fill="none"/><path d="M 760 0 L 760 1330" stroke="#f1eee7" stroke-width="18" fill="none"/>`;
    o += `<text x="955" y="1374" text-anchor="end" font-size="13" font-weight="700" fill="#9a8f7a" ${F}>SİTE GİRİŞİ ➜</text>`;
    // binalar
    BUILDINGS.forEach((b,t)=>{
      const L=t*2+1, R=t*2+2, f=roofPath(b), [fl,il]=houseFill(L), [fr,ir]=houseFill(R);
      const half = (n,fill,pts) => `<polygon points="${pts}" fill="${fill}" stroke="#fff" stroke-width="3" ${forExport?'':`data-house="${n}"`} style="cursor:pointer"/>`;
      const lab = (n,ink,x) => `<text x="${x}" y="${b.h/2+8}" text-anchor="middle" font-size="24" font-weight="800" fill="${ink}" ${F} pointer-events="none">${n}</text>`;
      o += `<g transform="translate(${b.x} ${b.y}) rotate(${b.r} ${b.w/2} ${b.h/2})">
        <path d="${f}" fill="#b7a28d" opacity=".35" transform="translate(4 5)"/>
        <path d="${f}" fill="#c9b59e" stroke="#9a866f" stroke-width="2"/>
        <clipPath id="rf${t}${forExport?'e':''}"><path d="${f}"/></clipPath>
        <g clip-path="url(#rf${t}${forExport?'e':''})">${half(L,fl,`0,0 ${b.w/2},0 ${b.w/2},${b.h} 0,${b.h}`)}${half(R,fr,`${b.w/2},0 ${b.w},0 ${b.w},${b.h} ${b.w/2},${b.h}`)}</g>
        <path d="M ${b.w/2} 4 L ${b.w/2} ${b.h-3}" stroke="#fff" stroke-width="3" pointer-events="none"/>
        ${lab(L,il,b.w/4)}${lab(R,ir,b.w*.75)}
        ${!forExport && (hoverT==='h'+L||hoverT==='h'+R) ? `<rect x="${hoverT==='h'+L?2:b.w/2+2}" y="2" width="${b.w/2-4}" height="${b.h-4}" fill="none" stroke="#2f9e62" stroke-width="4" stroke-dasharray="7 4" rx="4" pointer-events="none"/>` : ''}
        ${selH===L||selH===R ? `<rect x="${selH===L?2:b.w/2+2}" y="2" width="${b.w/2-4}" height="${b.h-4}" fill="none" stroke="#ff8a00" stroke-width="4" rx="4" pointer-events="none"/>` : ''}
        <text x="${b.w/2}" y="${b.h+19}" text-anchor="middle" font-size="11" font-weight="700" fill="#8b93a3" letter-spacing="1.5" ${F} pointer-events="none">${t+1}. BİNA</text>
      </g>`;
    });
    // kablolar
    const drawCable = (c, isDraft) => {
      const st = CABLE[c.type] || CABLE.drop, P = c.pts.map(pos); if (P.length<2) return '';
      const d = 'M ' + P.map(p=>`${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' L ');
      const on = c.id===selC;
      let s = '';
      if (!forExport && !isDraft) s += `<path d="${d}" stroke="transparent" stroke-width="18" fill="none" data-cable="${c.id}" style="cursor:pointer"/>`;
      if (on) s += `<path d="${d}" stroke="#ff8a00" stroke-width="${st.w+7}" fill="none" stroke-linejoin="round" stroke-linecap="round" opacity=".45" pointer-events="none"/>`;
      s += `<path d="${d}" stroke="#fff" stroke-width="${st.w+3}" fill="none" stroke-linejoin="round" stroke-linecap="round" opacity=".9" pointer-events="none"/>`;
      s += `<path d="${d}" stroke="${st.c}" stroke-width="${st.w}" fill="none" stroke-linejoin="round" stroke-linecap="round" ${st.dash?`stroke-dasharray="${st.dash}"`:''} ${isDraft?'opacity=".8"':''} pointer-events="none"/>`;
      // uçlar
      [P[0], P[P.length-1]].forEach((p,i)=>{ const r=c.pts[i?c.pts.length-1:0].ref; if (!r || r[0]==='h') s += `<circle cx="${p.x}" cy="${p.y}" r="${r?5:3.5}" fill="${st.c}" stroke="#fff" stroke-width="2" pointer-events="none"/>`; });
      if (!isDraft){
        const info = cableInfo(c);
        c.pts.slice(1,-1).forEach(p=>{ const q=pos(p), n=houseAt(q.x,q.y); if (n && n!==info.house) s += `<g pointer-events="none"><circle cx="${q.x}" cy="${q.y}" r="11" fill="#ff8a00" stroke="#fff" stroke-width="2.5"/><text x="${q.x}" y="${q.y+5}" text-anchor="middle" font-size="14" font-weight="900" fill="#fff" ${F}>⤴</text></g>`; });
        if (on){ const m = P[Math.floor((P.length-1)/2)], m2 = P[Math.floor((P.length-1)/2)+1] || m;
          s += `<g pointer-events="none"><rect x="${(m.x+m2.x)/2-28}" y="${(m.y+m2.y)/2-24}" width="56" height="18" rx="9" fill="#172033"/><text x="${(m.x+m2.x)/2}" y="${(m.y+m2.y)/2-11}" text-anchor="middle" font-size="11" font-weight="700" fill="#fff" ${F}>~${Math.round(info.len)} m</text></g>`;
          if (editing && !forExport) c.pts.forEach((p,i)=>{ const q=pos(p); const fixed = p.ref && p.ref[0]!=='h';
            s += `<circle cx="${q.x}" cy="${q.y}" r="${fixed?6:8}" fill="${fixed?'#fff':'#ff8a00'}" stroke="#172033" stroke-width="2" ${fixed?'pointer-events="none"':`data-handle="${c.id}:${i}" style="cursor:move"`}/>`; });
        }
      }
      return s;
    };
    const order = {yeralti:0, drop:1, omurga:2};
    [...NET.cables].sort((a,b)=>(order[a.type]??1)-(order[b.type]??1)).forEach(c=>{ o += drawCable(c,false); });
    if (draft && !forExport){
      const pts = hover ? [...draft.pts, hover] : draft.pts;
      o += drawCable({type:draft.type, pts}, true);
      draft.pts.forEach(p=>{ const q=pos(p); o += `<circle cx="${q.x}" cy="${q.y}" r="5" fill="#fff" stroke="#172033" stroke-width="2" pointer-events="none"/>`; });
    }
    // düğümler
    NET.nodes.forEach(d=>{
      const on = d.id===selN, attr = forExport ? '' : `data-node="${d.id}" style="cursor:${editing&&mode==='move'?'move':editing&&mode==='connect'?'crosshair':'pointer'}"`;
      let s = '';
      if (!forExport && hoverT===d.id) s += `<circle cx="${d.x}" cy="${d.y}" r="26" fill="none" stroke="#2f9e62" stroke-width="4" stroke-dasharray="6 4"/>`;
      if (on) s += `<circle cx="${d.x}" cy="${d.y}" r="22" fill="#ff8a00" opacity=".3"/>`;
      if (d.type==='busk'){
        s += `<circle cx="${d.x}" cy="${d.y}" r="8" fill="#6b7280" stroke="#fff" stroke-width="2"/>`;
        s += `<g ${attr}><rect x="${d.x-24}" y="${d.y-19}" width="48" height="38" rx="8" fill="#0f766e" stroke="#fff" stroke-width="3"/><text x="${d.x}" y="${d.y+7}" text-anchor="middle" font-size="20" font-weight="800" fill="#fff" ${F}>${esc(d.label.replace(/^BUSK-?/i,'B'))}</text></g>`;
        s += `<text x="${d.x+30}" y="${d.y-2}" font-size="20" font-weight="800" fill="#0f766e" ${F} pointer-events="none">${esc(d.label)}</text>`;
        s += `<g pointer-events="none">${Array.from({length:SOCKETS},(_,i)=>{ const u = portsOf(d)[i+1]; const used = u && (u.house||u.note); return `<rect x="${d.x+30+i*11}" y="${d.y+6}" width="8.5" height="11" rx="2" fill="${used?'#0f766e':'#fff'}" stroke="#0f766e" stroke-width="1.2"/>`; }).join('')}<text x="${d.x+30+SOCKETS*11+4}" y="${d.y+16}" font-size="13" font-weight="700" fill="#5b6b7f" ${F}>${usedSockets(d)}/${SOCKETS}</text></g>`;
      } else if (d.type==='pole'){
        s += `<g ${attr}><circle cx="${d.x}" cy="${d.y}" r="11" fill="#6b7280" stroke="#fff" stroke-width="3"/><circle cx="${d.x}" cy="${d.y}" r="3.5" fill="#fff"/></g>`;
        s += `<text x="${d.x+17}" y="${d.y+6}" font-size="16" font-weight="700" fill="#4b5563" ${F} pointer-events="none">${esc(d.label)}</text>`;
      } else if (d.type==='entry'){
        s += `<g ${attr}><rect x="${d.x-13}" y="${d.y-13}" width="26" height="26" rx="4" transform="rotate(45 ${d.x} ${d.y})" fill="#7c3aed" stroke="#fff" stroke-width="2.5"/><text x="${d.x}" y="${d.y+4}" text-anchor="middle" font-size="10" font-weight="800" fill="#fff" ${F}>TT</text></g>`;
        s += `<text x="${d.x-20}" y="${d.y-20}" text-anchor="end" font-size="16" font-weight="700" fill="#7c3aed" ${F} pointer-events="none">${esc(d.label)}</text>`;
      } else {
        s += `<g ${attr}><circle cx="${d.x}" cy="${d.y}" r="7" fill="#fff" stroke="#0f766e" stroke-width="3"/></g>`;
        s += `<text x="${d.x+11}" y="${d.y+4}" font-size="10.5" font-weight="700" fill="#0f766e" ${F} pointer-events="none">${esc(d.label)}</text>`;
      }
      o += s;
    });
    return o;
  }
  function render(){
    svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
    svg.innerHTML = planSVG(false);
    svg.className.baseVal = (mode==='draw'||mode==='connect') && editing ? 'draw' : (['pole','busk','splice'].includes(mode) ? 'place' : '');
    renderPanel(); renderHint(); renderTools(); sizeCanvas();
  }

  // ---- yan panel ----
  function legendHTML(){
    const hs = colorMode==='tt' ? Object.entries(TT).map(([k,v])=>`<span><i style="background:${v.c}"></i>${v.l}</span>`)
      : Object.values(PART).map(v=>`<span><i style="background:${v[1]}"></i>${v[0]}</span>`);
    return hs.join('') + `<span><i class="line" style="background:#d64545"></i>Omurga kablo</span><span><i class="line" style="background:#315bce"></i>Ev bağlantısı</span>
      <span><i class="dash"></i>Yer altı / boru</span><span><i style="background:#ff8a00;border-radius:50%;width:12px"></i>Çatıdan atlama</span>
      <span><i style="background:#0f766e"></i>BUSK (direkte)</span><span><i style="background:#6b7280;border-radius:50%;width:12px"></i>Galvaniz direk</span>
      <span><i style="background:#7c3aed;transform:rotate(45deg);width:11px;height:11px"></i>TT giriş</span>`;
  }
  function renderPanel(){
    const c = {aldi:0, cekildi:0, bekliyor:0, almadi:0}; let jumps=0;
    for (let n=1;n<=28;n++){ const t=ttOf(n); if (t in c) c[t]++; }
    NET.cables.forEach(x=>{ jumps += cableInfo(x).jumps.length; });
    const total = NET.cables.reduce((s,x)=>s+segLen(x.pts),0), om = NET.cables.filter(x=>x.type==='omurga').reduce((s,x)=>s+segLen(x.pts),0);
    $('stats').innerHTML = `<div class="stat"><b style="color:#2f9e62">${c.aldi}</b><small>İnternet aldı</small></div><div class="stat"><b style="color:#3d6fdc">${c.cekildi+c.bekliyor}</b><small>Kablo / hat bekliyor</small></div>
      <div class="stat"><b>${c.almadi}</b><small>Almadı</small></div><div class="stat"><b style="color:#a35a00">${jumps}</b><small>Çatı atlama</small></div>
      <div class="stat" style="grid-column:span 2"><b>~${Math.round(total)} m</b><small>Toplam çizilen kablo</small></div><div class="stat" style="grid-column:span 2"><b style="color:#d64545">~${Math.round(om)} m</b><small>Omurga</small></div>`;
    $('legend').innerHTML = legendHTML();
    $('connBody').innerHTML = Array.from({length:28},(_,i)=>i+1).map(n=>{
      const hi = houseInfo(n), t = TT[ttOf(n)], implied = !hrec(n).tt && ttOf(n)==='almadi';
      return `<tr data-row="${n}" class="${sel?.kind==='house'&&sel.n===n?'sel':''}"><td><b>${n}</b></td><td><span class="dot" style="background:${t.c}"></span>${t.s}${implied?' <span class="muted-s">(katılmadı)</span>':''}</td>
        <td>${hi.busk?esc(hi.busk.label):'<span class="muted-s">—</span>'}${hi.socket?` <span class="chip">S${hi.socket}</span>`:''}</td>
        <td>${hi.jumps.length?hi.jumps.map(j=>`<span class="chip jump">${j}</span>`).join(''):'<span class="muted-s">—</span>'}</td><td>${hi.len?`~${Math.round(hi.len)} m`:'<span class="muted-s">—</span>'}</td></tr>`;
    }).join('');
    const card = $('selCard');
    if (!sel){ card.hidden = true; return; }
    card.hidden = false; const dis = editing ? '' : 'disabled';
    if (sel.kind==='house'){
      const n = sel.n, hi = houseInfo(n), r = hrec(n), pk = PART[partKey(n)];
      card.innerHTML = `<button class="close-x" data-close>×</button><h2>Kapı No ${n}</h2><p class="sub">${pk[0]}</p>
        <div class="field"><span>Türk Telekom durumu</span><select id="fTT" ${dis}>${Object.entries(TT).map(([k,v])=>`<option value="${k}" ${(r.tt||'')===k?'selected':''}>${v.l}</option>`).join('')}</select></div>
        <dl class="kv"><dt>BUSK</dt><dd>${hi.busk?esc(hi.busk.label):'— (kablo çizilmedi)'}</dd><dt>Soket</dt><dd>${hi.socket?`${hi.socket}. soket`:hi.busk?'Atanmadı':'—'}${editing&&hi.busk&&!hi.socket&&hi.busk.type==='busk'?` <button class="btn" style="padding:4px 9px" data-act="autoSock">Boş sokete ata</button>`:''}</dd><dt>Kablo</dt><dd>${hi.len?`~${Math.round(hi.len)} m · ${hi.cables.length} parça`:'—'}</dd>
        <dt>Çatı atlama</dt><dd>${hi.jumps.length?hi.jumps.map(j=>`<span class="chip jump">⤴ Kapı ${j} çatısı</span>`).join(''):'Yok'}</dd></dl>
        <div class="field"><span>Not (TT ekibi için)</span><textarea id="fNote" ${dis} placeholder="ör. Kablo mutfak penceresinden giriyor">${esc(r.note||'')}</textarea></div>
        ${editing?`<p class="sub" style="margin-top:12px">Kablo çekmek için planda bu evi basılı tut ve BUSK'a sürükleyip bırak.</p><div class="btnrow"><button class="btn" data-act="drawFrom">✏️ Noktalı çiz (çatı atlamalı)</button></div>`:''}`;
    } else if (sel.kind==='cable'){
      const c = NET.cables.find(x=>x.id===sel.id); if (!c){ sel=null; card.hidden=true; return; }
      const info = cableInfo(c), name = p => p.ref ? (p.ref[0]==='h' ? 'Kapı '+p.ref.slice(1) : esc(node(p.ref)?.label||p.ref)) : 'Serbest nokta';
      card.innerHTML = `<button class="close-x" data-close>×</button><h2>${CABLE[c.type].l}</h2><p class="sub">${name(c.pts[0])} → ${name(c.pts[c.pts.length-1])}</p>
        <div class="field"><span>Kablo türü</span><select id="fType" ${dis}>${Object.entries(CABLE).map(([k,v])=>`<option value="${k}" ${c.type===k?'selected':''}>${v.l}</option>`).join('')}</select></div>
        <dl class="kv"><dt>Uzunluk</dt><dd>~${Math.round(info.len)} m</dd><dt>Ev</dt><dd>${info.house?'Kapı '+info.house:'—'}</dd><dt>BUSK</dt><dd>${info.busk?esc(info.busk.label):'—'}</dd>
        <dt>Çatı atlama</dt><dd>${info.jumps.length?info.jumps.map(j=>`<span class="chip jump">⤴ Kapı ${j}</span>`).join(''):'Yok'}</dd></dl>
        <div class="field"><span>Not</span><textarea id="fCNote" ${dis}>${esc(c.note||'')}</textarea></div>
        ${editing?`<p class="sub" style="margin-top:10px">Turuncu noktaları sürükleyerek yolu düzelt. Noktaya çift tıkla: siler. Kablonun üstüne çift tıkla: yeni nokta ekler.</p><div class="btnrow"><button class="btn danger" data-act="delCable">Kabloyu sil</button></div>`:''}`;
    } else if (sel.kind==='node'){
      const d = node(sel.id); if (!d){ sel=null; card.hidden=true; return; }
      const conn = NET.cables.filter(c=>c.pts.some(p=>p.ref===d.id));
      const houses = d.type==='busk' ? Array.from({length:28},(_,i)=>i+1).filter(n=>houseInfo(n).busk?.id===d.id) : [];
      card.innerHTML = `<button class="close-x" data-close>×</button><h2>${esc(d.label)}</h2><p class="sub">${NODE_NAME[d.type]}${d.type==='busk'?' · direk üstünde':''}</p>
        <div class="field"><span>Adı</span><input id="fLabel" value="${esc(d.label)}" ${dis}></div>
        <dl class="kv"><dt>Bağlı kablo</dt><dd>${conn.length}</dd>${d.type==='busk'?`<dt>Bağlı evler</dt><dd>${houses.length?houses.map(n=>`<span class="chip">Kapı ${n}</span>`).join(''):'—'}</dd>`:''}</dl>
        ${d.type==='busk'?socketHTML(d, houses):''}
        ${editing?`<div class="btnrow"><button class="btn primary-s" data-act="drawFromNode">✏️ Buradan kablo çiz</button><button class="btn danger" data-act="delNode">Sil</button></div>`:''}`;
    }
  }
  function socketHTML(d, houses){
    const P = portsOf(d), dis = editing ? '' : 'disabled', taken = n => { const s = socketOf(n); return s && !(s.busk.id===d.id) ? s.busk.label : ''; };
    const opts = cur => `<option value="">Boş</option>` + Array.from({length:28},(_,i)=>i+1).map(n=>{ const t = taken(n), inB = houses.includes(n);
      return `<option value="${n}" ${+cur===n?'selected':''}>Kapı ${n}${inB?' ●':''}${t?` (${esc(t)})`:''}</option>`; }).join('');
    return `<h3>SOKETLER · ${usedSockets(d)}/${SOCKETS} DOLU</h3>
      <div class="sockets">${Array.from({length:SOCKETS},(_,i)=>{ const k=i+1, u=P[k]||{}, used = u.house||u.note;
        return `<div class="sock ${used?'used':''}"><span class="sn">${k}</span><select data-sock="${k}" ${dis}>${opts(u.house)}</select><input data-socknote="${k}" value="${esc(u.note||'')}" placeholder="Adres / not" ${dis}></div>`; }).join('')}</div>
      <p class="sub" style="margin-top:8px">● işaretli evler bu BUSK'a kabloyla bağlı. Ev bir BUSK'a sürüklenince ilk boş sokete kendiliğinden yazılır.</p>`;
  }
  function renderHint(){
    const h = $('hint'); let html = '';
    if (editing && mode==='draw'){
      html = !draft ? `<span><b>${CABLE[ctype].l}</b> çiziyorsun. Başlangıç için bir eve, BUSK'a ya da direğe dokun.</span>`
        : `<span>Yol boyunca dokunarak nokta koy. Başka evin çatısına koyduğun nokta <b>çatı atlama</b> olur. BUSK ya da direğe dokununca kablo biter. Eve bitirmek için son noktayı eve koyup <b>Bitir</b>'e bas.</span><button class="ok" data-act="finish">✓ Bitir</button><button class="cancel" data-act="undoPt">Son noktayı sil</button><button class="cancel" data-act="cancel">Vazgeç</button>`;
    } else if (editing && ['pole','busk','splice'].includes(mode)) html = `<span>Yeni <b>${NODE_NAME[mode]}</b> koymak istediğin yere dokun.</span><button class="cancel" data-act="toSelect">Bitti</button>`;
    else if (editing && mode==='connect') html = `<span><b>Sürükle-bağla:</b> Bir evi basılı tut, parmağını/fareyi BUSK'a ya da direğe kadar sürükleyip bırak, kablo çekilir. Çatı atlaması için kabloyu seç, üstüne çift tıkla, çıkan turuncu noktayı atlanan evin çatısına sürükle.</span>`;
    else if (editing && mode==='move') html = `<span><b>Taşı:</b> Direk ve BUSK'ları sürükleyerek yerine koy. Kabloyu seçince turuncu noktalarını sürükleyerek yolunu düzelt.</span>`;
    h.hidden = !html; h.innerHTML = html;
  }
  function sizeCanvas(){
    if (window.innerWidth<=1100){ $('wrap').style.height=''; document.querySelector('.panel').style.cssText=''; return; }
    const th = $('toolbar').getBoundingClientRect().height, hh = Math.max(440, window.innerHeight - th - 26);
    $('wrap').style.height = hh+'px'; const pn = document.querySelector('.panel'); pn.style.maxHeight = hh+'px'; pn.style.top = (th+12)+'px';
  }
  window.addEventListener('resize', sizeCanvas);
  function renderTools(){
    ['editTools','typeTools','histTools'].forEach(id=>{ $(id).hidden = !editing; });
    $('typeTools').hidden = !(editing && (mode==='draw'||mode==='connect'));
    document.querySelectorAll('[data-mode]').forEach(b=>b.classList.toggle('on', b.dataset.mode===mode));
    document.querySelectorAll('[data-type]').forEach(b=>b.classList.toggle('on', b.dataset.type===ctype));
    document.querySelectorAll('[data-color]').forEach(b=>b.classList.toggle('on', b.dataset.color===colorMode));
    $('undo').disabled = !hist.length; $('redo').disabled = !future.length;
    $('saveBtn').hidden = !editing; $('saveBtn').disabled = !dirty;
    $('editBtn').textContent = editing ? 'Düzenlemeyi kapat' : '✎ Düzenle';
    $('saveState').textContent = editing ? (dirty ? '● Kaydedilmemiş değişiklik var' : 'Tüm değişiklikler kayıtlı') : '';
    $('saveState').classList.toggle('dirty', dirty);
  }

  // ---- değişiklik / geri al ----
  function mut(fn, keepFuture){
    hist.push(JSON.stringify(NET)); if (hist.length>200) hist.shift(); if (!keepFuture) future.length = 0;
    fn(); dirty = true; store.set('yf_net_draft', JSON.stringify({at:Date.now(), net:NET})); render();
  }
  function undo(){ if (!hist.length) return; future.push(JSON.stringify(NET)); NET = JSON.parse(hist.pop()); dirty = true; render(); }
  function redo(){ if (!future.length) return; hist.push(JSON.stringify(NET)); NET = JSON.parse(future.pop()); dirty = true; render(); }

  // ---- kablo çizimi ----
  function pointFor(p, target){
    const nid = target?.closest?.('[data-node]')?.dataset.node;
    if (nid){ const d=node(nid); return {x:d.x, y:d.y, ref:nid}; }
    return {x:Math.round(p.x*10)/10, y:Math.round(p.y*10)/10};
  }
  function addDraftPoint(p, target){
    const pt = pointFor(p, target);
    if (!draft){ draft = {type:ctype, pts:[pt]}; render(); return; }
    const last = pos(draft.pts[draft.pts.length-1]);
    if (Math.hypot(last.x-pos(pt).x, last.y-pos(pt).y) < 3) return;
    draft.pts.push(pt);
    if (pt.ref) return finishDraft();
    render();
  }
  function finishDraft(){
    if (!draft) return;
    if (draft.pts.length < 2){ toast('Kablo için en az iki nokta gerekli.'); return; }
    const pts = draft.pts.map(p=>({...p}));
    [0, pts.length-1].forEach(i=>{ const p=pts[i]; if (!p.ref){ const n=houseAt(p.x,p.y); if (n) p.ref='h'+n; } });
    const c = {id:uid('K'), type:draft.type, pts, note:''};
    draft = null; hover = null;
    mut(()=>{ NET.cables.push(c); const i = cableInfo(c); if (i.house && i.other && node(i.other)?.type==='busk') autoSocket(node(i.other), i.house); });
    const info = cableInfo(c);
    toast(info.house ? `Kapı ${info.house} kablosu eklendi${info.jumps.length?` · çatı atlama: ${info.jumps.map(j=>'Kapı '+j).join(', ')}`:''}.` : 'Kablo eklendi.', true);
  }

  // ---- fare / dokunmatik ----
  const toSvg = e => { const pt = svg.createSVGPoint(); pt.x=e.clientX; pt.y=e.clientY; return pt.matrixTransform(svg.getScreenCTM().inverse()); };
  const ptrs = new Map(); let drag = null, pinch = null;
  function targetAt(cx, cy){
    const els = document.elementsFromPoint(cx, cy).filter(el=>svg.contains(el));
    for (const el of els){ const nid = el.closest('[data-node]')?.dataset.node; if (nid) return nid; }
    for (const el of els){ const hn = el.closest('[data-house]')?.dataset.house; if (hn) return 'h'+hn; }
    return null;
  }
  const refPoint = (ref, at) => { if (ref[0]==='h'){ const c = at && houseAt(at.x,at.y)===+ref.slice(1) ? at : houseCenter(+ref.slice(1)); return {x:Math.round(c.x), y:Math.round(c.y), ref}; } const d = node(ref); return {x:d.x, y:d.y, ref}; };
  svg.addEventListener('pointerdown', e=>{
    svg.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, {x:e.clientX, y:e.clientY});
    if (ptrs.size===2){ const [a,b]=[...ptrs.values()]; pinch = {d:Math.hypot(a.x-b.x,a.y-b.y), vb:{...vb}}; drag = null; draft = mode==='draw' ? draft : null; hoverT = null; return; }
    const p = toSvg(e), t = e.target;
    const nid = t.closest('[data-node]')?.dataset.node, hd = t.closest('[data-handle]')?.dataset.handle, hn = t.closest('[data-house]')?.dataset.house;
    drag = {sx:e.clientX, sy:e.clientY, moved:false, target:t, p0:p, vb0:{...vb}, kind:'pan'};
    if (!editing) return;
    if (hd && (mode==='move'||mode==='connect')){ const [cid,i]=hd.split(':'); drag.kind='handle'; drag.cid=cid; drag.i=+i; }
    else if (mode==='move' && nid){ drag.kind='node'; drag.nid=nid; }
    else if (mode==='connect'){ const f = targetAt(e.clientX, e.clientY); if (f){ drag.kind='connect'; drag.from = f; } }
  });
  svg.addEventListener('pointermove', e=>{
    if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, {x:e.clientX, y:e.clientY});
    if (pinch && ptrs.size===2){ const [a,b]=[...ptrs.values()], d=Math.hypot(a.x-b.x,a.y-b.y); const k = pinch.d/d;
      const mid = toSvg({clientX:(a.x+b.x)/2, clientY:(a.y+b.y)/2}); zoomAt(mid, pinch.vb.w*k/vb.w); return; }
    if (!drag){ if (draft && mode==='draw'){ hover = pointFor(toSvg(e), e.target); if (hover.ref) delete hover.ref; svg.innerHTML = planSVG(false); } return; }
    if (!drag.moved && Math.hypot(e.clientX-drag.sx, e.clientY-drag.sy) < 6) return;
    if (!drag.moved){ drag.moved = true; if (drag.kind==='node'||drag.kind==='handle'){ hist.push(JSON.stringify(NET)); future.length=0; } else if (drag.kind==='pan') svg.classList.add('panning'); }
    const p = toSvg(e);
    if (drag.kind==='pan'){ const sc = svg.getScreenCTM().a; vb.x = drag.vb0.x - (e.clientX-drag.sx)/sc; vb.y = drag.vb0.y - (e.clientY-drag.sy)/sc; svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`); return; }
    if (drag.kind==='connect'){
      const tg = targetAt(e.clientX, e.clientY);
      hoverT = tg && tg!==drag.from ? tg : null;
      draft = {type: ctype, pts:[refPoint(drag.from, drag.p0)]}; hover = hoverT ? refPoint(hoverT, p) : {x:p.x, y:p.y};
      svg.innerHTML = planSVG(false); return;
    }
    if (drag.kind==='node'){ const d=node(drag.nid); d.x=Math.round(p.x); d.y=Math.round(p.y); }
    if (drag.kind==='handle'){ const c=NET.cables.find(x=>x.id===drag.cid), pt=c.pts[drag.i]; pt.x=Math.round(p.x*10)/10; pt.y=Math.round(p.y*10)/10; if (pt.ref && pt.ref[0]==='h') delete pt.ref; }
    dirty = true; svg.innerHTML = planSVG(false);
  });
  function connect(from, to, pa, pb){
    const a = refPoint(from, pa), b = refPoint(to, pb), hasHouse = from[0]==='h' || to[0]==='h';
    if (from[0]==='h' && to[0]==='h'){ toast('İki evi birbirine değil, bir eve BUSK ya da direk bağla. (Çatı atlaması için noktalı çiz.)'); return; }
    const type = hasHouse ? (ctype==='omurga' ? 'drop' : ctype) : (ctype==='drop' ? 'omurga' : ctype);
    const c = {id:uid('K'), type, pts:[a, b], note:''};
    let msg = '';
    mut(()=>{
      NET.cables.push(c);
      const n = hasHouse ? +(from[0]==='h' ? from : to).slice(1) : 0, other = node(from[0]==='h' ? to : from);
      if (n && other?.type==='busk'){ const k = autoSocket(other, n); msg = k ? `Kapı ${n} → ${other.label}, ${k}. soket` : `Kapı ${n} → ${other.label}`; }
      else msg = n ? `Kapı ${n} kablosu eklendi` : 'Kablo eklendi';
      sel = {kind:'cable', id:c.id};
    });
    toast(msg + '.', true);
  }
  const up = e=>{
    ptrs.delete(e.pointerId); if (ptrs.size<2) pinch = null;
    svg.classList.remove('panning');
    if (!drag) return; const d = drag; drag = null;
    if (d.kind==='connect'){
      const tg = d.moved ? targetAt(e.clientX, e.clientY) : null; draft = null; hover = null; hoverT = null;
      if (!d.moved){ tap(d.p0, d.target); return; }
      if (tg && tg!==d.from) connect(d.from, tg, d.p0, toSvg(e)); else { render(); toast("Kabloyu bir BUSK'ın, direğin ya da evin üstüne bırak."); }
      return;
    }
    if (d.moved){
      if (d.kind==='handle'){ const c=NET.cables.find(x=>x.id===d.cid), last=d.i===c.pts.length-1, pt=c.pts[d.i]; if ((d.i===0||last) && !pt.ref){ const n=houseAt(pt.x,pt.y); if (n) pt.ref='h'+n; } }
      if (d.kind!=='pan'){ store.set('yf_net_draft', JSON.stringify({at:Date.now(), net:NET})); render(); }
      return;
    }
    tap(d.p0, d.target);
  };
  svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up);
  svg.addEventListener('dblclick', e=>{
    if (!editing) return; const p = toSvg(e);
    if (mode==='draw' && draft){ finishDraft(); return; }
    if (mode!=='move' && mode!=='connect') return;
    const hd = e.target.closest('[data-handle]')?.dataset.handle;
    if (hd){ const [cid,i]=hd.split(':'), c=NET.cables.find(x=>x.id===cid); if (+i>0 && +i<c.pts.length-1) mut(()=>{ c.pts.splice(+i,1); }); else toast('Kablonun başlangıç ve bitiş noktası silinemez; kabloyu silebilirsin.'); return; }
    const cid = e.target.closest('[data-cable]')?.dataset.cable;
    if (cid && sel?.kind==='cable' && sel.id===cid){ const c=NET.cables.find(x=>x.id===cid); let best=1, bd=Infinity;
      for (let i=1;i<c.pts.length;i++){ const a=pos(c.pts[i-1]), b=pos(c.pts[i]), dd=distSeg(p,a,b); if (dd<bd){bd=dd;best=i;} }
      mut(()=>{ c.pts.splice(best,0,{x:Math.round(p.x*10)/10, y:Math.round(p.y*10)/10}); }); }
  });
  const distSeg = (p,a,b) => { const dx=b.x-a.x, dy=b.y-a.y, L=dx*dx+dy*dy||1, t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/L)); return Math.hypot(p.x-a.x-t*dx, p.y-a.y-t*dy); };
  function tap(p, t){
    if (editing && mode==='draw') return addDraftPoint(p, t);
    if (editing && ['pole','busk','splice'].includes(mode)){
      const pre = {pole:'D', busk:'B', splice:'E'}[mode], id = uid(pre);
      const cnt = NET.nodes.filter(d=>d.type===mode).length + 1;
      const label = mode==='busk' ? `BUSK-${cnt}` : mode==='pole' ? `Direk-${cnt}` : `Ek-${cnt}`;
      mut(()=>{ NET.nodes.push({id, type:mode, x:Math.round(p.x), y:Math.round(p.y), label}); sel = {kind:'node', id}; });
      return;
    }
    const nid = t.closest('[data-node]')?.dataset.node, cid = t.closest('[data-cable]')?.dataset.cable, hn = t.closest('[data-house]')?.dataset.house;
    sel = nid ? {kind:'node', id:nid} : cid ? {kind:'cable', id:cid} : hn ? {kind:'house', n:+hn} : null;
    render();
    if (sel && window.innerWidth<=1100) $('selCard').scrollIntoView({behavior:'smooth', block:'nearest'});
  }

  // ---- yakınlaştırma ----
  function zoomAt(c, k){ const nw = Math.max(120, Math.min(FULL.w*2.2, vb.w*k)), f = nw/vb.w; vb = {x:c.x-(c.x-vb.x)*f, y:c.y-(c.y-vb.y)*f, w:nw, h:vb.h*f}; svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`); }
  const center = () => ({x:vb.x+vb.w/2, y:vb.y+vb.h/2});
  svg.addEventListener('wheel', e=>{ e.preventDefault(); zoomAt(toSvg(e), Math.exp(e.deltaY*0.0015)); }, {passive:false});
  $('zin').onclick = () => zoomAt(center(), 1/1.35);
  $('zout').onclick = () => zoomAt(center(), 1.35);
  $('zfit').onclick = () => { vb = {...FULL}; render(); };

  // ---- panel ve araç düğmeleri ----
  document.addEventListener('click', e=>{
    const b = e.target.closest('[data-mode],[data-type],[data-color],[data-act],[data-close],[data-row]'); if (!b) return;
    if (b.dataset.mode){ mode = b.dataset.mode; draft = null; hover = null; render(); }
    else if (b.dataset.type){ ctype = b.dataset.type; if (draft) draft.type = ctype; render(); }
    else if (b.dataset.color){ colorMode = b.dataset.color; render(); }
    else if (b.dataset.close!==undefined){ sel = null; render(); }
    else if (b.dataset.row){ sel = {kind:'house', n:+b.dataset.row}; render(); const c=houseCenter(+b.dataset.row); if (vb.w<FULL.w){ vb.x=c.x-vb.w/2; vb.y=c.y-vb.h/2; render(); } }
    else { const a = b.dataset.act;
      if (a==='finish') finishDraft();
      else if (a==='cancel'){ draft=null; hover=null; render(); }
      else if (a==='undoPt'){ if (draft){ draft.pts.pop(); if (!draft.pts.length) draft=null; render(); } }
      else if (a==='toSelect'){ mode='connect'; render(); }
      else if (a==='autoSock' && sel?.kind==='house'){ const n=sel.n, b=houseInfo(n).busk; mut(()=>{ const k=autoSocket(b,n); if(!k) toast(`${b.label} soketleri dolu.`); }); }
      else if (a==='drawFrom' && sel?.kind==='house'){ const c=houseCenter(sel.n); mode='draw'; ctype='drop'; draft={type:'drop', pts:[{x:Math.round(c.x), y:Math.round(c.y), ref:'h'+sel.n}]}; render(); }
      else if (a==='drawFromNode' && sel?.kind==='node'){ const d=node(sel.id); mode='draw'; draft={type:ctype, pts:[{x:d.x, y:d.y, ref:d.id}]}; render(); }
      else if (a==='delCable' && sel?.kind==='cable'){ const id=sel.id; sel=null; mut(()=>{ NET.cables = NET.cables.filter(c=>c.id!==id); }); }
      else if (a==='delNode' && sel?.kind==='node'){ const id=sel.id, d=node(id); if (!confirm(`${d.label} silinsin mi? Bağlı kablolar kalır, ucu serbest nokta olur.`)) return; sel=null;
        mut(()=>{ NET.cables.forEach(c=>c.pts.forEach(p=>{ if (p.ref===id){ p.x=d.x; p.y=d.y; delete p.ref; } })); NET.nodes = NET.nodes.filter(x=>x.id!==id); }); }
    }
  });
  document.addEventListener('change', e=>{
    const id = e.target.id; if (!editing || !sel) return;
    if (sel.kind==='house' && ['fTT','fNote'].includes(id)){ const n=sel.n, v=e.target.value.trim();
      mut(()=>{ const r = {...hrec(n)}; r[{fTT:'tt',fNote:'note'}[id]] = v; Object.keys(r).forEach(k=>{ if(!r[k]) delete r[k]; }); if (Object.keys(r).length) NET.houses[n]=r; else delete NET.houses[n]; }); }
    if (sel.kind==='cable'){ const c=NET.cables.find(x=>x.id===sel.id); if (id==='fType') mut(()=>{ c.type=e.target.value; }); if (id==='fCNote') mut(()=>{ c.note=e.target.value.trim(); }); }
    const sk = e.target.dataset?.sock, skn = e.target.dataset?.socknote;
    if (sel.kind==='node' && (sk || skn)){ const d=node(sel.id), k=sk||skn, v=e.target.value.trim();
      if (sk && v){ const o = socketOf(+v); if (o && !(o.busk.id===d.id && o.k===+k) && !confirm(`Kapı ${v} şu an ${o.busk.label} ${o.k}. sokette. Buraya taşınsın mı?`)){ render(); return; } }
      mut(()=>{ d.ports ||= {}; const cur = {...(d.ports[k]||{})};
        if (sk){ if (v){ const o = socketOf(+v); if (o) { delete o.busk.ports[o.k].house; if (!o.busk.ports[o.k].note) delete o.busk.ports[o.k]; } cur.house = +v; } else delete cur.house; }
        else { if (v) cur.note = v; else delete cur.note; }
        if (cur.house || cur.note) d.ports[k] = cur; else delete d.ports[k]; });
      return; }
    if (sel.kind==='node' && id==='fLabel'){ const d=node(sel.id), v=e.target.value.trim(); if (v) mut(()=>{ d.label=v; }); }
  });
  $('undo').onclick = undo; $('redo').onclick = redo;
  document.addEventListener('keydown', e=>{
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
    if (!editing) return;
    if ((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='z'){ e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if ((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='y'){ e.preventDefault(); redo(); }
    else if (e.key==='Escape'){ draft=null; hover=null; if (mode!=='draw') sel=null; mode = mode==='draw' ? 'connect' : mode; render(); }
    else if (e.key==='Enter' && draft) finishDraft();
    else if ((e.key==='Delete'||e.key==='Backspace') && sel?.kind==='cable'){ const id=sel.id; sel=null; mut(()=>{ NET.cables=NET.cables.filter(c=>c.id!==id); }); }
    else if (e.key==='v') { mode='move'; draft=null; render(); }
    else if (e.key==='k') { mode='draw'; render(); }
  });
  window.addEventListener('beforeunload', e=>{ if (dirty){ e.preventDefault(); e.returnValue=''; } });

  // ---- veri ----
  function toast(msg, ok){ const t=$('toast'); t.textContent=msg; t.className = ok?'ok':''; t.hidden=false; clearTimeout(toast.t); toast.t=setTimeout(()=>{t.hidden=true}, ok?3200:6500); }
  function applyData(d){
    DATA = d;
    NET = d?.public?.network ? JSON.parse(JSON.stringify(d.public.network)) : DEFAULT_NET();
    NET.nodes ||= []; NET.cables ||= []; NET.houses ||= {}; NET.scale ||= 8;
    $('updated').textContent = NET.updated ? new Date(NET.updated).toLocaleString('tr-TR',{day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit'}) : 'Henüz kablo planı kaydedilmedi';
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
    if (!dirty) return;
    $('saveBtn').disabled = true; $('saveState').textContent = 'Kaydediliyor…';
    for (let attempt=0; attempt<3; attempt++){
      try {
        const {sha, data} = await ghGet();           // en güncel hâl: sadece kablo kısmı değişir
        data.public ||= {}; NET.updated = new Date().toISOString(); data.public.network = NET;
        const r = await fetch(API, {method:'PUT', headers:{Authorization:'Bearer '+TOKEN, Accept:'application/vnd.github+json', 'Content-Type':'application/json'},
          body: JSON.stringify({message:'Kablo planı güncellendi', content:b64e(te.encode(JSON.stringify(data,null,1)+'\n')), sha, branch:BRANCH})});
        if (r.status===409 || r.status===422) continue;
        if (r.status===401) throw {code:'token'}; if (r.status===403||r.status===404) throw {code:'access'}; if (!r.ok) throw {code:'net'};
        DATA = data; dirty = false; store.del('yf_net_draft');
        $('updated').textContent = new Date(NET.updated).toLocaleString('tr-TR',{day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit'});
        toast('Kablo planı kaydedildi. Linki açan herkes son hâli görür.', true); renderTools(); return;
      } catch(e){
        toast(e.code==='token' ? 'GitHub anahtarı geçersiz. Düzenlemeyi kapatıp yeniden giriş yap.' : e.code==='access' ? 'Bu anahtarın yazma izni yok.' : 'Kaydedilemedi. İnternet bağlantını kontrol et.');
        renderTools(); return;
      }
    }
    toast('Kayıt çakıştı, tekrar Kaydet\'e bas.'); renderTools();
  }
  $('saveBtn').onclick = save;

  async function startEdit(tok){
    try {
      const r = await fetch(`https://api.github.com/repos/${REPO}`, {headers:{Authorization:'Bearer '+tok, Accept:'application/vnd.github+json'}});
      if (!r.ok) throw 0; const j = await r.json();
      if (!j.permissions?.push){ toast('Bu anahtarın yazma izni yok.'); return false; }
    } catch { toast('GitHub anahtarı doğrulanamadı.'); return false; }
    TOKEN = tok; store.set('yf_token', tok);
    try { const {data} = await ghGet(); applyData(data); } catch {}
    const dr = store.get('yf_net_draft');
    if (dr){ try { const j = JSON.parse(dr); const savedAt = NET.updated ? Date.parse(NET.updated) : 0;
      if (j.at > savedAt && JSON.stringify(j.net) !== JSON.stringify(NET) && confirm('Bu cihazda kaydedilmemiş bir kablo çizimi var. Geri yüklensin mi?')){ hist.push(JSON.stringify(NET)); NET = j.net; dirty = true; }
      else store.del('yf_net_draft'); } catch {} }
    editing = true; mode = 'connect'; render(); return true;
  }
  $('editBtn').onclick = async () => {
    if (editing){ if (dirty && !confirm('Kaydedilmemiş değişiklikler var. Yine de düzenlemeyi kapatayım mı? (Bu cihazda taslak olarak saklanır.)')) return;
      editing = false; draft = null; mode = 'connect'; if (dirty){ dirty = false; applyData(DATA); } render(); return; }
    const t = store.get('yf_token'); if (t && await startEdit(t)) return;
    $('loginModal').hidden = false; $('tokenIn').focus();
  };
  $('loginForm').onsubmit = async e => { e.preventDefault(); if (await startEdit($('tokenIn').value.trim())) $('loginModal').hidden = true; };
  $('loginCancel').onclick = () => { $('loginModal').hidden = true; };

  // ---- çıktı ----
  $('printBtn').onclick = () => { const old = {...vb}; vb = {...FULL}; sel = null; render(); setTimeout(()=>{ window.print(); vb = old; render(); }, 60); };
  $('pngBtn').onclick = async () => {
    const S = 1.6, W = FULL.w, H = FULL.h, TW = 640, HEAD = 120, EXTRA = Math.max(0, Array.from({length:28},(_,i)=>i+1).filter(n=>hrec(n).note).length*20 + NET.nodes.filter(d=>d.type==='busk').length*66 - 200);
    const old = sel; sel = null;
    const markup = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="${FULL.x} ${FULL.y} ${W} ${H}">${planSVG(true)}</svg>`;
    sel = old;
    const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(markup);
    try { await img.decode(); } catch { toast('Resim oluşturulamadı.'); return; }
    const cv = document.createElement('canvas'); cv.width = (W+TW)*S; cv.height = (H+HEAD+EXTRA)*S; const g = cv.getContext('2d'); g.scale(S,S);
    g.fillStyle = '#fff'; g.fillRect(0,0,W+TW,H+HEAD+EXTRA);
    g.fillStyle = '#172033'; g.font = '800 30px Arial'; g.fillText('Yener Sitesi — Fiber Kablo Planı', 28, 50);
    g.fillStyle = '#778399'; g.font = '15px Arial'; g.fillText(`Türk Telekom saha planı · ${new Date().toLocaleDateString('tr-TR')} · uzunluklar yaklaşıktır`, 28, 80);
    g.drawImage(img, 0, HEAD, W, H);
    let y = HEAD + 30; const x0 = W + 10;
    g.fillStyle = '#315bce'; g.font = '700 13px Arial'; g.fillText('BAĞLANTI LİSTESİ', x0, y); y += 26;
    const cols = [0, 52, 210, 340, 520]; const head = ['KAPI','TT DURUMU','BUSK / SOKET','ÇATI ATLAMA','KABLO'];
    g.fillStyle = '#9aa4b5'; g.font = '700 11px Arial'; head.forEach((h,i)=>g.fillText(h, x0+cols[i], y)); y += 10;
    for (let n=1;n<=28;n++){
      const hi = houseInfo(n), t = TT[ttOf(n)], r = hrec(n);
      g.strokeStyle = '#eef1f6'; g.beginPath(); g.moveTo(x0, y); g.lineTo(x0+TW-30, y); g.stroke(); y += 24;
      g.fillStyle = '#172033'; g.font = '700 14px Arial'; g.fillText(String(n), x0+cols[0], y-6);
      g.fillStyle = t.c; g.beginPath(); g.arc(x0+cols[1]+6, y-11, 6, 0, 7); g.fill();
      g.fillStyle = '#172033'; g.font = '13px Arial'; g.fillText(t.s, x0+cols[1]+18, y-6);
      g.fillText(hi.busk ? hi.busk.label + (hi.socket ? ' · S'+hi.socket : '') : '—', x0+cols[2], y-6);
      g.fillStyle = hi.jumps.length ? '#a35a00' : '#9aa4b5'; g.fillText(hi.jumps.length ? hi.jumps.map(j=>'Kapı '+j).join(', ') : '—', x0+cols[3], y-6);
      g.fillStyle = '#172033'; g.fillText(hi.len ? `~${Math.round(hi.len)} m` : '—', x0+cols[4], y-6);
    }
    y += 34; g.fillStyle = '#315bce'; g.font = '700 13px Arial'; g.fillText('İŞARETLER', x0, y); y += 24;
    const leg = [['#d64545','line','Omurga kablo'],['#315bce','line','Ev bağlantısı'],['#8a5a2b','line','Yer altı / boru'],['#ff8a00','dot','Çatıdan atlama'],['#0f766e','box','BUSK (direkte)'],['#6b7280','dot','Galvaniz direk'],['#7c3aed','box','TT giriş'],
      ...Object.values(TT).slice(0,4).map(v=>[v.c,'box',v.l])];
    leg.forEach((l,i)=>{ const cx = x0 + (i%2)*300, cy = y + Math.floor(i/2)*24; g.fillStyle = l[0];
      if (l[1]==='line') g.fillRect(cx, cy-8, 22, 5); else if (l[1]==='dot'){ g.beginPath(); g.arc(cx+8, cy-6, 7, 0, 7); g.fill(); } else g.fillRect(cx, cy-13, 18, 14);
      g.fillStyle = '#2a3242'; g.font = '13px Arial'; g.fillText(l[2], cx+30, cy-1); });
    y += Math.ceil(leg.length/2)*24 + 26; g.fillStyle = '#315bce'; g.font = '700 13px Arial'; g.fillText('BUSK SOKETLERİ', x0, y); y += 8;
    NET.nodes.filter(d=>d.type==='busk').forEach(d=>{ y += 24; g.fillStyle = '#0f766e'; g.font = '700 14px Arial'; g.fillText(`${d.label}  (${usedSockets(d)}/${SOCKETS})`, x0, y);
      for (let k=1;k<=SOCKETS;k++){ const u = portsOf(d)[k] || {}, cx = x0 + ((k-1)%4)*150, cy = y + 22 + Math.floor((k-1)/4)*20;
        g.fillStyle = (u.house||u.note) ? '#0f766e' : '#c4ccd8'; g.fillRect(cx, cy-12, 16, 14); g.fillStyle = '#fff'; g.font = '700 10px Arial'; g.fillText(String(k), cx+5, cy-1);
        g.fillStyle = '#2a3242'; g.font = '12.5px Arial'; g.fillText((u.house ? 'Kapı '+u.house : (u.note||'boş')).slice(0,16), cx+22, cy); }
      y += 42; });
    const notes = Array.from({length:28},(_,i)=>i+1).filter(n=>hrec(n).note);
    if (notes.length){ y += 26; g.fillStyle = '#315bce'; g.font = '700 13px Arial'; g.fillText('NOTLAR', x0, y); y += 22; g.font = '13px Arial'; g.fillStyle = '#2a3242';
      notes.forEach(n=>{ if (y < H+HEAD+EXTRA-20){ g.fillText(`Kapı ${n}: ${hrec(n).note}`.slice(0,80), x0, y); y += 20; } }); }
    const a = document.createElement('a'); a.download = `yener-kablo-plani-${new Date().toISOString().slice(0,10)}.png`; a.href = cv.toDataURL('image/png'); a.click();
  };

  // ---- başlat ----
  (async () => {
    render();
    try { applyData(await loadPublic()); } catch { toast('Veri yüklenemedi; varsayılan plan gösteriliyor.'); }
    render();
    setInterval(async ()=>{ if (editing || dirty) return; try { const d = await loadPublic(); if (JSON.stringify(d?.public?.network) !== JSON.stringify(DATA?.public?.network) || JSON.stringify(d?.public?.houses) !== JSON.stringify(DATA?.public?.houses)){ applyData(d); render(); } } catch {} }, 120000);
  })();
})();
