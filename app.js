const $=i=>document.getElementById(i);
const ICON={play:'<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>',pause:'<svg viewBox="0 0 24 24"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>'};
let admin=false,songs=[],lib={liked:[],playlists:{},recent:[]},cur=null,tab='all',open=null,oa=null,signup=false;
const hue=s=>{let h=0;for(const c of s)h=(h*31+c.charCodeAt(0))%360;return h};

/* theme (add more entries here later) */
const THEMES={light:{glyph:'☀︎',meta:'#fdf7ff'},dark:{glyph:'☾',meta:'#000000'}};
function setTheme(t,save){
  if(!THEMES[t])t='light';
  document.documentElement.dataset.theme=t;$('tc').content=THEMES[t].meta;$('theme').textContent=THEMES[t].glyph;
  $('theme').setAttribute('aria-label','Switch to '+(t=='dark'?'light':'dark')+' theme');
  if(save){try{localStorage.setItem('theme',t)}catch(e){}}
}
let saved='';try{saved=localStorage.getItem('theme')||''}catch(e){}
setTheme(saved||(matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light'));
$('theme').onclick=()=>setTheme(document.documentElement.dataset.theme=='dark'?'light':'dark',true);

/* moving text for long names */
function marq(el,text){el.classList.add('mq');el.textContent='';const s=document.createElement('span');s.textContent=text;el.append(s)}
function fitMq(root){
  (root||document).querySelectorAll('.mq').forEach(m=>{
    const s=m.firstElementChild;if(!s)return;
    const d=s.scrollWidth-m.clientWidth;
    m.classList.toggle('run',d>2);
    if(d>2){m.style.setProperty('--d',d+'px');m.style.setProperty('--t',Math.max(6,d/18+4)+'s')}
  });
}
addEventListener('resize',()=>requestAnimationFrame(()=>fitMq()));

async function api(p,m='GET',b){
  const r=await fetch(p,{method:m,headers:b?{'Content-Type':'application/json'}:{},body:b?JSON.stringify(b):undefined});
  let d={};try{d=await r.json()}catch(e){}
  if(!r.ok)throw Object.assign(new Error(d.error||'Something went wrong'),{status:r.status});
  return d;
}
function persist(){api('api/library','PUT',lib).catch(e=>{if(e.status==401)location.reload()})}
async function loadSongs(){
  songs=(await api('api/songs')).map(s=>({...s,c:'hsl('+hue(s.id)+' 70% 52%)',url:'song/'+s.id}));
  if(cur){const n=songs.find(x=>x.id==cur.id);if(n)cur=n}
}

/* sign in / sign up */
function mode(s){signup=s;$('code').hidden=!s;$('submit').textContent=s?'Create account':'Sign in';
  $('swap').textContent=s?'Have an account? Sign in':'New here? Create an account';
  $('pass').autocomplete=s?'new-password':'current-password';$('msg').textContent=''}
$('swap').onclick=()=>mode(!signup);
$('form').onsubmit=async e=>{
  e.preventDefault();$('submit').disabled=true;$('msg').textContent='';
  try{await api(signup?'api/signup':'api/login','POST',{username:$('user').value,password:$('pass').value,code:$('code').value});$('pass').value='';await enter()}
  catch(err){$('msg').textContent=err.message}
  $('submit').disabled=false;
};
$('out').onclick=async()=>{
  if(!confirm('Sign out of Groovy?'))return;
  try{if(pst)await api('api/party/leave','POST',{dev,name:devName});await api('api/logout','POST',{})}catch(e){}
  location.reload();
};
async function enter(){
  const info=await api('api/me');me=info.user;admin=info.admin;
  lib={liked:info.liked,playlists:info.playlists,recent:info.recent||[]};
  await loadSongs();
  $('auth').hidden=true;$('app').hidden=false;$('out').textContent=me.charAt(0).toUpperCase();$('hi').textContent='Hi, '+me.charAt(0).toUpperCase()+me.slice(1);
  if(admin)reqLabel();
  if(songs[0]&&!cur)load(songs[0]);else draw();
  api('api/party/sync','POST',{dev,name:devName}).then(st=>{off=st.now*1000-Date.now();beginParty(st)}).catch(()=>{});
  if(/^#party=[A-Za-z0-9]{6}$/.test(location.hash)&&!pst){$('pcode').value=location.hash.slice(7).toUpperCase();$('party').click()}
}

/* song requests */
async function reqLabel(){try{const n=(await api('api/requests')).filter(r=>!r.done).length;$('reqlbl').textContent='Requests';$('req').dataset.n=n||''}catch(e){}}
async function renderReq(){
  const box=$('rlist');box.textContent='';
  const list=await api('api/requests');
  if(!list.length)box.textContent=admin?'No requests yet.':'You have no requests yet.';
  list.forEach(r=>{
    const row=document.createElement('div');row.className='row';
    const t=document.createElement('span');t.style.cssText='flex:1;min-width:0';
    const b=document.createElement('b');b.style.whiteSpace='normal';b.textContent=r.t;if(r.done)b.style.textDecoration='line-through';
    const s=document.createElement('small');
    s.textContent=(admin?r.u+' · ':'')+new Date(r.ts*1000).toLocaleDateString()+(r.done?' · added':admin?'':' · waiting');
    t.append(b,s);row.append(t);
    if(admin)row.append(btn(r.done?'↩':'✓','ico ib',async()=>{await api('api/requests/done','POST',{id:r.id,done:!r.done});renderReq();reqLabel()},r.done?'Mark as pending':'Mark as added'));
    row.append(btn('✕','ico ib',async()=>{await api('api/requests/delete','POST',{id:r.id});renderReq();reqLabel()},'Delete request'));
    box.append(row);
  });
}
$('req').onclick=()=>{$('rtitle').textContent=admin?'Song requests':'Request a song';$('rmsg').textContent='';$('rtext').value='';$('rdlg').showModal();renderReq().catch(()=>{})};
$('rsend').onclick=async()=>{
  $('rmsg').textContent='';
  try{await api('api/requests','POST',{text:$('rtext').value});$('rtext').value='';$('rmsg').style.color='var(--soft)';$('rmsg').textContent='Sent. Thank you!';await renderReq();reqLabel()}
  catch(e){$('rmsg').style.color='var(--acc)';$('rmsg').textContent=e.message}
};
$('rclose').onclick=()=>$('rdlg').close();

/* library views */
function btn(text,cls,fn,label){const b=document.createElement('button');b.textContent=text;b.className=cls||'';b.onclick=fn;if(label)b.setAttribute('aria-label',label);return b}
function shown(){
  const q=$('q').value.toLowerCase(),by=Object.fromEntries(songs.map(s=>[s.id,s])),ids=l=>l.map(i=>by[i]);
  const l=tab=='liked'?ids(lib.liked):tab=='recent'?ids(lib.recent):(tab=='lists'&&open)?ids(lib.playlists[open]||[]):(tab=='artists'&&oa)?songs.filter(s=>s.a==oa):songs;
  return l.filter(s=>s&&(s.t.toLowerCase().includes(q)||s.a.toLowerCase().includes(q)));
}
function drawHero(){
  const h=$('hero'),s=lib.recent.map(i=>songs.find(x=>x.id==i)).find(Boolean)||songs[0];
  h.hidden=!(tab=='all'&&!$('q').value&&s);
  if(h.hidden)return;
  $('herolbl').textContent=lib.recent.length?'Continue listening':'Start listening';
  marq($('herotitle'),s.t);$('heroartist').textContent=s.a;$('herocover').style.setProperty('--c',s.c);
  $('heroplay').onclick=()=>pick(s);fitMq(h);
}
function songRow(s){
  const row=document.createElement('div');row.className='row';
  const m=btn('','main',()=>pick(s));
  m.innerHTML='<span class="art"></span><span class="tx"><b></b><small></small></span>';
  m.querySelector('.art').style.setProperty('--c',s.c);
  const b=m.querySelector('b');marq(b,s.t);if(cur&&cur.id==s.id)b.style.color='var(--acc)';
  m.querySelector('small').textContent=s.a;
  const on=lib.liked.includes(s.id);
  row.append(m,
    btn(on?'♥':'♡','heart ib',()=>{lib.liked=on?lib.liked.filter(x=>x!=s.id):[...lib.liked,s.id];persist();draw()},(on?'Unlike ':'Like ')+s.t),
    (tab=='lists'&&open)?btn('✕','ico ib',()=>{lib.playlists[open]=lib.playlists[open].filter(x=>x!=s.id);persist();draw()},'Remove '+s.t+' from playlist')
      :btn('＋','ico ib',()=>addDialog(s),'Add '+s.t+' to a playlist'));
  if(admin)row.append(btn('✎','ico ib',()=>editSong(s),'Edit '+s.t));
  return row;
}
function draw(){
  const box=$('list');box.textContent='';drawHero();
  if(tab=='lists'&&!open)drawLists(box);
  else if(tab=='artists'&&!oa)drawArtists(box);
  else{
    const sub=tab=='lists'?open:tab=='artists'?oa:null;
    if(sub){
      const h=document.createElement('div');h.className='row';
      const t=document.createElement('b');t.textContent=sub;t.style.cssText='flex:1;font-size:1.2rem';
      h.append(btn('←','ico ib',()=>{open=null;oa=null;draw()},'Back'),t);
      if(tab=='lists')h.append(btn('Delete','pill',()=>{if(confirm('Delete playlist "'+open+'"?')){delete lib.playlists[open];open=null;persist();draw()}}));
      box.append(h);
    }
    const l=shown(),wrap=document.createElement('div');wrap.className='songs';
    const group=tab=='all'&&!$('q').value;let last=null;
    l.forEach(s=>{if(group&&s.a!=last){last=s.a;const g=document.createElement('div');g.className='grp';g.textContent=s.a;wrap.append(g)}wrap.append(songRow(s))});box.append(wrap);
    if(!l.length){const p=document.createElement('p');p.className='empty';
      p.textContent=$('q').value?'No songs match your search.':tab=='liked'?'Tap a heart to save songs here.':tab=='recent'?'Songs you play show up here.':sub?'Nothing here yet. Add songs with the ＋ button.':'No songs yet. Add music files to the Music folder, then reload.';box.append(p)}
  }
  fitMq(box);
}
function drawArtists(box){
  const q=$('q').value.toLowerCase(),map={};
  songs.forEach(s=>(map[s.a]=map[s.a]||[]).push(s));
  const names=Object.keys(map).filter(n=>n.toLowerCase().includes(q)).sort((a,b)=>a.localeCompare(b));
  const g=document.createElement('div');g.className='agrid';
  names.forEach(n=>{
    const c=btn('','acard',()=>{oa=n;draw()});
    c.innerHTML='<span class="art"></span><b class="mq"></b><small></small>';
    const a=c.querySelector('.art');a.style.setProperty('--c',map[n][0].c);a.dataset.i=n.charAt(0).toUpperCase();
    marq(c.querySelector('b'),n);c.querySelector('small').textContent=map[n].length+(map[n].length==1?' song':' songs');
    g.append(c);
  });
  box.append(g);
  if(!names.length){const p=document.createElement('p');p.className='empty';p.textContent='No artists found.';box.append(p)}
}
function drawLists(box){
  const f=document.createElement('div');f.className='row';
  const i=document.createElement('input');i.className='field';i.maxLength=40;i.placeholder='New playlist name';i.style.margin=0;
  f.append(i,btn('Create','pill',()=>make(i.value)));box.append(f);
  const wrap=document.createElement('div');wrap.className='songs';
  Object.entries(lib.playlists).forEach(([n,ids])=>{
    const m=btn('','row',()=>{open=n;draw()});
    m.innerHTML='<span class="art" style="--c:hsl(270 60% 50%)"></span><span class="tx" style="text-align:left"><b></b><small></small></span>';
    marq(m.querySelector('b'),n);m.querySelector('small').textContent=ids.length+(ids.length==1?' song':' songs');wrap.append(m);
  });
  box.append(wrap);
}
function make(name){
  name=name.trim();if(!name||name.startsWith('__'))return false;
  if(Object.keys(lib.playlists).length>=50){alert('Limit of 50 playlists reached');return false}
  lib.playlists[name]=lib.playlists[name]||[];persist();draw();return name;
}
function addDialog(s){
  const d=$('dlg'),box=$('dlist');$('dtitle').textContent='Add "'+s.t+'" to…';
  const fill=()=>{box.textContent='';
    if(pst){const q=btn('+ Party queue','pill',()=>{act({act:'queue',id:s.id});d.close()});q.style.cssText='width:100%;margin-bottom:6px;justify-content:flex-start';box.append(q)}
    Object.entries(lib.playlists).forEach(([n,ids])=>{
      const on=ids.includes(s.id);
      const b=btn((on?'✓ ':'')+n,'pill',()=>{lib.playlists[n]=on?ids.filter(x=>x!=s.id):[...ids,s.id];persist();fill();draw()});
      b.style.cssText='width:100%;margin-bottom:6px;justify-content:flex-start';box.append(b);
    })};
  fill();$('newname').value='';
  $('create').onclick=()=>{const n=make($('newname').value);if(n){lib.playlists[n].push(s.id);persist();$('newname').value='';fill();draw()}};
  d.showModal();
}
$('close').onclick=()=>$('dlg').close();
document.querySelectorAll('[data-t]').forEach(b=>b.onclick=()=>{tab=b.dataset.t;open=null;oa=null;document.querySelectorAll('[data-t]').forEach(x=>x.classList.toggle('on',x==b));draw()});
$('q').oninput=draw;
$('home').onclick=()=>scrollTo({top:0,behavior:'smooth'});
function editSong(s){
  $('edtitle').value=s.t;$('edartist').value=s.a;$('edmsg').textContent='';
  const send=async body=>{
    $('edmsg').textContent='';
    try{await api('api/songs/edit','POST',{id:s.id,...body});await loadSongs();showNow.id=null;if(cur)showNow(cur);draw();$('edlg').close()}
    catch(e){$('edmsg').textContent=e.message}
  };
  $('edsave').onclick=()=>send({title:$('edtitle').value,artist:$('edartist').value});
  $('edreset').onclick=()=>send({reset:true});
  $('edlg').showModal();
}
$('edclose').onclick=()=>$('edlg').close();
$('favbtn').onclick=()=>document.querySelector('[data-t="liked"]').click();
function noteRecent(id){if(lib.recent[0]==id)return;lib.recent=[id,...lib.recent.filter(x=>x!=id)].slice(0,30);persist()}

/* playback and quality */
let slow=false,level='high',timer,stalled=false;
const au=$('au'),fmt=t=>isFinite(t)?Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0'):'0:00';
function setPlay(on){$('play').innerHTML=on?ICON.pause:ICON.play;$('play').setAttribute('aria-label',on?'Pause':'Play')}
function pickLevel(){const q=$('quality').value,n=navigator.connection;return q!='auto'?q:(slow||(n&&(n.saveData||n.downlink<1.5)))?'low':'high'}
function source(s){clearTimeout(timer);level=pickLevel();return s.url+(level=='low'?'?q=low':'')}
function reload(){
  if(!cur)return;
  const at=au.currentTime,go=!au.paused;
  au.src=source(cur);
  au.addEventListener('loadedmetadata',()=>{au.currentTime=at},{once:true});
  if(go)au.play().catch(()=>{});
}
function showNow(s){
  if(showNow.id==s.id&&!$('np').hidden)return;showNow.id=s.id;
  $('np').hidden=false;marq($('title'),s.t);$('artist').textContent=s.a;
  $('art').style.setProperty('--c',s.c);$('np').style.setProperty('--c',s.c);fitMq($('np'));
}
function load(s,go){
  cur=s;au.src=source(s);showNow(s);
  if(go){au.play().catch(()=>{});noteRecent(s.id)}
  draw();
}
function step(d){
  if(pst){act({act:d>0?'next':'prev'});return}
  if(!songs.length)return;
  const l=shown().length?shown():songs,i=l.findIndex(x=>cur&&x.id==cur.id);
  load(l[i<0?0:(i+d+l.length)%l.length],true);
}
$('play').onclick=()=>{if(pst)return act({act:pst.playing?'pause':'play'});cur&&(au.paused?au.play():au.pause())};
$('prev').onclick=()=>step(-1);
$('next').onclick=()=>step(1);
$('back10').onclick=()=>pst?act({act:'skip',by:-10}):(au.currentTime=Math.max(0,au.currentTime-10));
$('fwd10').onclick=()=>pst?act({act:'skip',by:10}):(au.currentTime=Math.min(au.duration||0,au.currentTime+10));
au.onplay=au.onpause=()=>setPlay(pst?pst.playing:!au.paused);
au.onended=()=>{
  if(pst){if(pst.player==myKey()&&cur&&!fresh)act({act:'ended',sid:cur.id});return}
  if(!stalled)slow=false;stalled=false;step(1);
};
au.onerror=()=>{fresh=false;if(pst&&pst.player==myKey())cur=null};
au.onwaiting=()=>{clearTimeout(timer);if($('quality').value=='auto'&&level=='high'&&!au.seeking)timer=setTimeout(()=>{slow=stalled=true;reload()},3000)};
au.onplaying=()=>clearTimeout(timer);
au.addEventListener('pause',()=>clearTimeout(timer));
au.ontimeupdate=au.onloadedmetadata=()=>{
  $('cur').textContent=fmt(au.currentTime);$('dur').textContent=fmt(au.duration);
  const p=au.currentTime/au.duration*1000||0;$('seek').value=p;$('prog').firstElementChild.style.width=p/10+'%';
};
$('seek').oninput=e=>{if(!pst&&au.duration)au.currentTime=e.target.value/1000*au.duration};
$('seek').onchange=e=>{if(pst){const d=pst.dur||au.duration;if(d)act({act:'seek',pos:e.target.value/1000*d})}};
$('quality').onchange=reload;
const phone=()=>matchMedia('(max-width:699px)').matches;
const npEl=$('np');
function openNp(){
  if(!phone()||npEl.classList.contains('ex'))return;
  npEl.classList.add('ex');document.documentElement.classList.add('np-open');
  history.pushState({np:1},'');requestAnimationFrame(()=>fitMq(npEl));
}
function closeNp(fromPop){
  if(!npEl.classList.contains('ex'))return;
  npEl.classList.remove('ex');npEl.style.transform='';document.documentElement.classList.remove('np-open');
  if(!fromPop&&history.state&&history.state.np)history.back();
  requestAnimationFrame(()=>fitMq(npEl));
}
$('npmain').onclick=openNp;
$('npx').onclick=()=>closeNp();
addEventListener('popstate',()=>closeNp(true));
addEventListener('keydown',e=>{if(e.key=='Escape')closeNp()});
let ty=0,dy=0,dragging=false;
npEl.addEventListener('touchstart',e=>{dragging=npEl.classList.contains('ex')&&!e.target.closest('input[type=range]');ty=e.touches[0].clientY;dy=0},{passive:true});
npEl.addEventListener('touchmove',e=>{
  if(!dragging)return;
  dy=e.touches[0].clientY-ty;
  if(dy>0){e.preventDefault();npEl.style.transition='none';npEl.style.transform='translateY('+dy+'px)'}
},{passive:false});
npEl.addEventListener('touchend',()=>{
  if(!dragging)return;dragging=false;
  npEl.style.transition='transform .2s';
  if(dy>110)closeNp();else npEl.style.transform='';
  dy=0;setTimeout(()=>{npEl.style.transition=''},250);
});

/* listening party */
const dev=(()=>{let d='';try{d=localStorage.getItem('dev')||''}catch(e){}
  if(!d){d=Array.from(crypto.getRandomValues(new Uint8Array(8)),b=>b.toString(16).padStart(2,'0')).join('');try{localStorage.setItem('dev',d)}catch(e){}}return d})();
const ua=navigator.userAgent;
const devName=/iPhone/.test(ua)?'iPhone':/iPad/.test(ua)?'iPad':/Android/.test(ua)?(/Mobile/.test(ua)?'Android phone':'Android tablet'):/Windows/.test(ua)?'Windows PC':/Mac/.test(ua)?'Mac':/Linux/.test(ua)?'Linux PC':'Browser';
let me='',pst=null,off=0,ptimer=null,blocked=false,lastSeek=0,busy=false,pm,unlocked=false,lastSong=null,offOk=false,minRtt=Infinity,fresh=false,warmed='';
const canCtl=()=>!!pst;
const myKey=()=>me+':'+dev;
const wantNow=()=>pst.pos+(pst.playing?(Date.now()+off)/1000-pst.ts:0);
const songTitle=id=>(songs.find(s=>s.id==id)||{}).t||'Unknown song';
const act=a=>psync(a);
const dmsg=t=>{$('pmsg').textContent=t||''};
function pmsg(t){const el=$('pstat');el.hidden=false;el.textContent=t;clearTimeout(pm);pm=setTimeout(renderStat,4000)}
function unlock(){
  if(unlocked)return;unlocked=true;cur=null;
  au.src='data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';
  au.play().catch(()=>{});
}
function pick(s){
  if(!pst)return load(s,true);
  act({act:'set',id:s.id});
}
async function psync(a){
  if(busy&&!a)return;busy=true;
  const body={dev,name:devName};
  if(a)body.do=a;
  if(pst&&cur&&pst.player==myKey()&&cur.id==pst.song&&isFinite(au.duration)){body.sid=cur.id;body.dur=au.duration}
  const t0=Date.now();
  try{
    const st=await api('api/party/sync','POST',body);
    const t1=Date.now(),rtt=t1-t0,o=st.now*1000-(t0+t1)/2;
    if(!offOk||rtt<=minRtt+60){off=offOk?off*0.6+o*0.4:o;offOk=true}  // trust the fastest round trips
    minRtt=Math.min(rtt,minRtt*1.01);apply(st);
  }
  catch(e){if(e.status==404)partyGone('The party ended');else if(a)pmsg(e.message)}
  busy=false;
}
function beginParty(st){
  pst=null;lastSong=null;offOk=false;minRtt=Infinity;fresh=false;warmed='';apply(st);dmsg('');
  clearInterval(ptimer);ptimer=setInterval(()=>psync(),1000);
}
function partyGone(msg){
  clearInterval(ptimer);const was=!!pst;pst=null;
  au.pause();au.removeAttribute('src');au.load();cur=null;unlocked=false;fresh=false;
  setPlay(false);$('np').hidden=true;$('np').classList.remove('ex');
  renderParty();draw();
  if(was&&msg)pmsg(msg);
}
function warmNext(){  // convert the next song's low-quality copy ahead of time so there is no gap
  const id=pst.queue[0];if(!id||id==warmed||pickLevel()!='low')return;
  warmed=id;const n=songs.find(x=>x.id==id);
  if(n)fetch(n.url+'?q=low',{headers:{Range:'bytes=0-1'}}).catch(()=>{});
}
function apply(st){
  if(pst&&st.now<pst.now)return;
  pst=st;renderParty();
  const s=songs.find(x=>x.id==st.song);
  if(!s){if(!au.paused)au.pause();return}
  showNow(s);
  if(lastSong!=s.id){lastSong=s.id;noteRecent(s.id);draw()}
  if(st.player!=myKey()){
    fresh=false;
    if(au.getAttribute('src')){au.pause();au.removeAttribute('src');au.load()}
    cur=s;const w=Math.min(wantNow(),st.dur||1e9);
    $('cur').textContent=fmt(w);$('dur').textContent=fmt(st.dur||0);
    const p=st.dur?w/st.dur*1000:0;$('seek').value=p;$('prog').firstElementChild.style.width=p/10+'%';
    return;
  }
  warmNext();
  const src=au.getAttribute('src');
  if(!cur||cur.id!=s.id||!src||src.startsWith('data:')){
    cur=s;fresh=true;au.src=source(s);
    // start playing only AFTER jumping to the right spot, so the opening seconds never repeat
    au.addEventListener('loadedmetadata',()=>{
      fresh=false;if(!pst||pst.player!=myKey())return;
      au.currentTime=Math.max(0,wantNow());au.playbackRate=1;
      if(pst.playing)au.play().then(()=>{if(blocked){blocked=false;renderStat()}},()=>{blocked=true;renderStat()});
    },{once:true});
    return;
  }
  if(fresh)return;
  if(au.readyState>=1&&!au.ended){
    const err=wantNow()-au.currentTime;  // small drift: nudge the speed; big drift: jump
    if(Math.abs(err)>2.5&&Date.now()-lastSeek>4000){lastSeek=Date.now();au.currentTime=Math.max(0,wantNow());au.playbackRate=1}
    else au.playbackRate=Math.abs(err)>0.25?(err>0?1.05:0.95):1;
  }
  if(st.playing&&au.paused&&!au.ended)au.play().then(()=>{if(blocked){blocked=false;renderStat()}},()=>{blocked=true;renderStat()});
  else if(!st.playing&&!au.paused)au.pause();
}
function renderStat(){
  const el=$('pstat');
  if(!pst){el.hidden=true;$('unblock').hidden=true;return}
  const d=pst.devices.find(x=>x.id==pst.player);
  el.hidden=false;
  el.textContent='Party '+pst.code+' · '+pst.members.length+' listening · playing on '+(d?(d.user==me?'your ':d.user+"'s ")+d.name:'?')+(pst.player==myKey()?' (this phone)':'');
  $('unblock').hidden=!(blocked&&pst.player==myKey());
}
function renderParty(){
  renderStat();
  const inP=!!pst;
  $('partylbl').textContent=inP?'Party ●':'Party';
  $('party').classList.toggle('on',inP);
  if(inP)setPlay(pst.playing);
  if(!$('pdlg').open)return;
  $('pout').hidden=inP;$('pin').hidden=!inP;
  if(!inP)return;
  $('pcodeshow').textContent=pst.code;
  $('pwho').textContent='Host: '+pst.host+' · Here: '+pst.members.join(', ');
  $('pend').hidden=pst.host!=me;
  const box=$('pdevs');box.textContent='';
  const lab=d=>(d.user==me?'Your ':d.user+"'s ")+d.name;
  const dup=d=>pst.devices.filter(x=>lab(x)==lab(d)).length>1;
  pst.devices.forEach(d=>{
    const b=btn((d.id==pst.player?'● ':'○ ')+lab(d)+(dup(d)?' ·'+d.id.slice(-3):'')+(d.id==myKey()?' (this phone)':''),'pill',()=>act({act:'device',dev:d.id}));
    b.style.cssText='width:100%;margin-bottom:6px;justify-content:flex-start';box.append(b);
  });
  const q=$('pqueue');q.textContent='';
  if(!pst.queue.length)q.textContent='Nothing queued. Use ＋ on a song to add it.';
  pst.queue.forEach(id=>{const r=document.createElement('div');r.textContent='· '+songTitle(id);q.append(r)});
  $('pspkrow').hidden=!au.setSinkId;
}
$('party').onclick=()=>{dmsg('');$('pdlg').showModal();renderParty()};
$('pclose').onclick=()=>$('pdlg').close();
$('pstart').onclick=async()=>{unlock();try{const st=await api('api/party/create','POST',{dev,name:devName});off=st.now*1000-Date.now();beginParty(st)}catch(e){dmsg(e.message)}};
$('pjoin').onclick=async()=>{unlock();try{const st=await api('api/party/join','POST',{dev,name:devName,code:$('pcode').value});off=st.now*1000-Date.now();beginParty(st);history.replaceState(null,'',location.pathname)}catch(e){dmsg(e.message)}};
$('pleave').onclick=async()=>{try{await api('api/party/leave','POST',{dev,name:devName})}catch(e){}partyGone('You left the party');$('pdlg').close()};
$('pend').onclick=async()=>{if(confirm('End the party for everyone?')){try{await api('api/party/end','POST',{dev,name:devName})}catch(e){}partyGone('Party ended');$('pdlg').close()}};
$('unblock').onclick=()=>au.play().then(()=>{blocked=false;renderStat()},()=>{});
$('pshare').onclick=async()=>{const url=location.origin+location.pathname+'#party='+pst.code;try{await navigator.clipboard.writeText(url);dmsg('Invite link copied')}catch(e){dmsg(url)}};
$('pspk').onclick=async()=>{
  try{
    const md=navigator.mediaDevices;
    if(md.selectAudioOutput){await au.setSinkId((await md.selectAudioOutput()).deviceId);dmsg('Speaker changed');return}
    const sel=$('pspksel');sel.textContent='';
    (await md.enumerateDevices()).filter(d=>d.kind=='audiooutput').forEach((d,i)=>{const o=document.createElement('option');o.value=d.deviceId;o.textContent=d.label||'Output '+(i+1);sel.append(o)});
    sel.hidden=false;
  }catch(e){dmsg('This browser could not switch the speaker')}
};
$('pspksel').onchange=async e=>{try{await au.setSinkId(e.target.value);dmsg('Speaker changed')}catch(err){dmsg('Could not switch the speaker')}};
enter().catch(()=>{});
