const $=i=>document.getElementById(i);
let admin=false,songs=[],lib={liked:[],playlists:{}},cur=null,tab='all',open=null,signup=false;
const colors=['#e8577a','#f0a23b','#3aa6a0','#7c6cf0','#4f8fe8'];

async function api(p,m='GET',b){
  const r=await fetch(p,{method:m,headers:b?{'Content-Type':'application/json'}:{},body:b?JSON.stringify(b):undefined});
  let d={};try{d=await r.json()}catch(e){}
  if(!r.ok)throw Object.assign(new Error(d.error||'Something went wrong'),{status:r.status});
  return d;
}
function persist(){api('api/library','PUT',lib).catch(e=>{if(e.status==401)location.reload()})}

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
$('out').onclick=async()=>{try{if(pst)await api('api/party/leave','POST',{dev,name:devName});await api('api/logout','POST',{})}catch(e){}location.reload()};
async function enter(){
  const info=await api('api/me');me=info.user;admin=info.admin;lib={liked:info.liked,playlists:info.playlists};
  songs=(await api('api/songs')).map((s,i)=>({...s,c:colors[i%5],url:'song/'+s.id}));
  $('auth').hidden=true;$('app').hidden=false;if(admin)reqLabel();
  if(songs[0]&&!cur)load(songs[0]);else draw();
  api('api/party/sync','POST',{dev,name:devName}).then(st=>{off=st.now*1000-Date.now();beginParty(st)}).catch(()=>{});
  if(/^#party=[A-Za-z0-9]{6}$/.test(location.hash)&&!pst){$('pcode').value=location.hash.slice(7).toUpperCase();$('party').click()}
}

/* song requests */
async function reqLabel(){try{const n=(await api('api/requests')).filter(r=>!r.done).length;$('req').textContent=n?'Requests ('+n+')':'Requests'}catch(e){}}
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
    if(admin)row.append(btn(r.done?'↩':'✓','ico',async()=>{await api('api/requests/done','POST',{id:r.id,done:!r.done});renderReq();reqLabel()},r.done?'Mark as pending':'Mark as added'));
    row.append(btn('✕','ico',async()=>{await api('api/requests/delete','POST',{id:r.id});renderReq();reqLabel()},'Delete request'));
    box.append(row);
  });
}
$('req').onclick=()=>{$('rtitle').textContent=admin?'Song requests':'Request a song';$('rmsg').textContent='';$('rtext').value='';$('rdlg').showModal();renderReq().catch(()=>{})};
$('rsend').onclick=async()=>{
  $('rmsg').textContent='';
  try{await api('api/requests','POST',{text:$('rtext').value});$('rtext').value='';$('rmsg').textContent='Sent. Thank you!';$('rmsg').style.color='var(--soft)';await renderReq();reqLabel()}
  catch(e){$('rmsg').style.color='var(--hot)';$('rmsg').textContent=e.message}
};
$('rclose').onclick=()=>$('rdlg').close();

/* library */
function shown(){
  const q=$('q').value.toLowerCase(),by=Object.fromEntries(songs.map(s=>[s.id,s]));
  const l=tab=='liked'?lib.liked.map(i=>by[i]):(tab=='lists'&&open)?(lib.playlists[open]||[]).map(i=>by[i]):songs;
  return l.filter(s=>s&&s.t.toLowerCase().includes(q));
}
function btn(text,cls,fn,label){const b=document.createElement('button');b.textContent=text;b.className=cls||'';b.onclick=fn;if(label)b.setAttribute('aria-label',label);return b}
function draw(){
  const box=$('list');box.textContent='';
  if(tab=='lists'&&!open)return drawLists(box);
  if(open){
    const h=document.createElement('div');h.className='row';
    const t=document.createElement('b');t.textContent=open;t.style.flex=1;
    h.append(btn('Back','pill',()=>{open=null;draw()}),t,btn('Delete','pill',()=>{if(confirm('Delete playlist "'+open+'"?')){delete lib.playlists[open];open=null;persist();draw()}}));
    box.append(h);
  }
  const l=shown();
  l.forEach(s=>{
    const row=document.createElement('div');row.className='row';
    const m=btn('','main',()=>pick(s));
    m.innerHTML='<span class="art"></span><span><b></b><small></small></span>';
    m.querySelector('.art').style.setProperty('--c',s.c);
    const b=m.querySelector('b');b.textContent=s.t;if(s==cur)b.style.color='var(--hot)';
    m.querySelector('small').textContent=s.a;
    const on=lib.liked.includes(s.id);
    row.append(m,
      btn(on?'♥':'♡','heart',()=>{lib.liked=on?lib.liked.filter(x=>x!=s.id):[...lib.liked,s.id];persist();draw()},(on?'Unlike ':'Like ')+s.t),
      open?btn('✕','ico',()=>{lib.playlists[open]=lib.playlists[open].filter(x=>x!=s.id);persist();draw()},'Remove '+s.t+' from playlist')
          :btn('＋','ico',()=>addDialog(s),'Add '+s.t+' to a playlist'));
    box.append(row);
  });
  if(!l.length){const p=document.createElement('p');p.textContent=$('q').value?'No songs match your search.':tab=='liked'?'Tap a heart to save songs here.':open?'This playlist is empty. Add songs with the ＋ button.':'No songs yet. Add music files to the Music folder, then reload.';box.append(p)}
}
function drawLists(box){
  const f=document.createElement('div');f.className='row';
  const i=document.createElement('input');i.className='field';i.maxLength=40;i.placeholder='New playlist name';i.style.margin=0;
  f.append(i,btn('Create','pill',()=>make(i.value)));box.append(f);
  Object.entries(lib.playlists).forEach(([n,ids])=>{
    const m=btn('','row',()=>{open=n;draw()});m.style.width='100%';m.innerHTML='<span class="main"><span class="art" style="--c:#7c6cf0"></span><span><b></b><small></small></span></span>';
    m.querySelector('b').textContent=n;m.querySelector('small').textContent=ids.length+(ids.length==1?' song':' songs');box.append(m);
  });
}
function make(name){
  name=name.trim();if(!name||name.startsWith('__'))return false;
  if(Object.keys(lib.playlists).length>=50){alert('Limit of 50 playlists reached');return false}
  lib.playlists[name]=lib.playlists[name]||[];persist();draw();return name;
}
function addDialog(s){
  const d=$('dlg'),box=$('dlist');$('dtitle').textContent='Add "'+s.t+'" to…';
  const fill=()=>{box.textContent='';if(pst){const q=btn('+ Party queue','pill',()=>{act({act:'queue',id:s.id});d.close()});q.style.cssText='width:100%;margin-bottom:6px;justify-content:flex-start';box.append(q)}Object.entries(lib.playlists).forEach(([n,ids])=>{
    const on=ids.includes(s.id);
    box.append(btn((on?'✓ ':'')+n,'pill',()=>{lib.playlists[n]=on?ids.filter(x=>x!=s.id):[...ids,s.id];persist();fill();draw()}));
    box.lastChild.style.cssText='width:100%;margin-bottom:6px;justify-content:flex-start';
  })};
  fill();$('newname').value='';
  $('create').onclick=()=>{const n=make($('newname').value);if(n){lib.playlists[n].push(s.id);persist();$('newname').value='';fill();draw()}};
  d.showModal();
}
$('close').onclick=()=>$('dlg').close();
document.querySelectorAll('[data-t]').forEach(b=>b.onclick=()=>{tab=b.dataset.t;open=null;document.querySelectorAll('[data-t]').forEach(x=>x.classList.toggle('on',x==b));draw()});
$('q').oninput=draw;

/* playback and quality */
let slow=false,level='high',timer,stalled=false;
const au=$('au'),fmt=t=>isFinite(t)?Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0'):'0:00';
function source(s){
  clearTimeout(timer);
  const q=$('quality').value,n=navigator.connection;
  level=q!='auto'?q:(slow||(n&&(n.saveData||n.downlink<1.5)))?'low':'high';
  return s.url+(level=='low'?'?q=low':'');
}
function reload(){
  if(!cur)return;
  const at=au.currentTime,go=!au.paused;
  au.src=source(cur);
  au.addEventListener('loadedmetadata',()=>{au.currentTime=at},{once:true});
  if(go)au.play().catch(()=>{});
}
function load(s,go){
  cur=s;au.src=source(s);
  showNow(s);
  if(go)au.play().catch(()=>{});
  draw();
}
function showNow(s){$('title').textContent=s.t;$('artist').textContent=s.a;$('art').style.setProperty('--c',s.c)}
function step(d){
  if(pst){act({act:d>0?'next':'prev'});return}
  if(!songs.length)return;
  const l=shown().length?shown():songs,i=l.indexOf(cur);
  load(l[i<0?0:(i+d+l.length)%l.length],true);
}
$('play').onclick=()=>{if(pst)return canCtl()&&act({act:pst.playing?'pause':'play'});cur&&(au.paused?au.play():au.pause())};
$('prev').onclick=()=>step(-1);
$('next').onclick=()=>step(1);
au.onplay=au.onpause=()=>{$('play').textContent=(pst?!pst.playing:au.paused)?'Play':'Pause';document.body.classList.toggle('playing',!au.paused)};
au.onended=()=>{if(pst)return;if(!stalled)slow=false;stalled=false;step(1)};
au.onwaiting=()=>{clearTimeout(timer);if($('quality').value=='auto'&&level=='high'&&!au.seeking)timer=setTimeout(()=>{slow=stalled=true;reload()},3000)};
au.onplaying=()=>clearTimeout(timer);
au.addEventListener('pause',()=>clearTimeout(timer));
au.ontimeupdate=au.onloadedmetadata=()=>{$('cur').textContent=fmt(au.currentTime);$('dur').textContent=fmt(au.duration);$('seek').value=au.currentTime/au.duration*1000||0};
$('seek').oninput=e=>{if(!pst&&au.duration)au.currentTime=e.target.value/1000*au.duration};
$('seek').onchange=e=>{if(pst&&canCtl()){const d=pst.dur||au.duration;if(d)act({act:'seek',pos:e.target.value/1000*d})}};
$('quality').onchange=reload;
/* listening party */
const dev=(()=>{let d='';try{d=localStorage.getItem('dev')||''}catch(e){}
  if(!d){d=Array.from(crypto.getRandomValues(new Uint8Array(8)),b=>b.toString(16).padStart(2,'0')).join('');try{localStorage.setItem('dev',d)}catch(e){}}return d})();
const ua=navigator.userAgent;
const devName=/iPhone/.test(ua)?'iPhone':/iPad/.test(ua)?'iPad':/Android/.test(ua)?(/Mobile/.test(ua)?'Android phone':'Android tablet'):/Windows/.test(ua)?'Windows PC':/Mac/.test(ua)?'Mac':/Linux/.test(ua)?'Linux PC':'Browser';
let me='',pst=null,off=0,ptimer=null,blocked=false,lastSeek=0,busy=false,pm,unlocked=false;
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
  if(canCtl())act({act:'set',id:s.id});else{act({act:'queue',id:s.id});pmsg('Added to the party queue')}
}
async function psync(a){
  if(busy&&!a)return;busy=true;
  const body={dev,name:devName};
  if(a)body.do=a;
  if(pst&&cur&&pst.player==myKey()&&cur.id==pst.song&&isFinite(au.duration)){body.sid=cur.id;body.dur=au.duration}
  const t0=Date.now();
  try{const st=await api('api/party/sync','POST',body);off=st.now*1000-(t0+Date.now())/2;apply(st)}
  catch(e){if(e.status==404)partyGone('The party ended');else if(a)pmsg(e.message)}
  busy=false;
}
function beginParty(st){
  pst=null;apply(st);dmsg('');
  clearInterval(ptimer);ptimer=setInterval(()=>psync(),1000);
}
function partyGone(msg){
  clearInterval(ptimer);const was=!!pst;pst=null;
  au.pause();au.removeAttribute('src');au.load();cur=null;unlocked=false;
  $('title').textContent='';$('artist').textContent='';$('play').textContent='Play';
  renderParty();draw();
  if(was&&msg)pmsg(msg);
}
function apply(st){
  if(pst&&st.now<pst.now)return;
  pst=st;renderParty();
  const s=songs.find(x=>x.id==st.song);
  if(!s){if(!au.paused)au.pause();return}
  showNow(s);
  if(st.player!=myKey()){
    if(au.getAttribute('src')){au.pause();au.removeAttribute('src');au.load()}
    cur=s;const w=wantNow();
    $('cur').textContent=fmt(w);$('dur').textContent=fmt(st.dur||0);$('seek').value=st.dur?w/st.dur*1000:0;
    return;
  }
  const src=au.getAttribute('src');
  if(!cur||cur.id!=s.id||!src||src.startsWith('data:')){
    cur=s;au.src=source(s);
    au.addEventListener('loadedmetadata',()=>{if(pst)au.currentTime=Math.max(0,wantNow())},{once:true});
  }else if(au.readyState>=1&&Date.now()-lastSeek>3000){
    const w=wantNow();
    if(Math.abs(au.currentTime-w)>0.7){lastSeek=Date.now();au.currentTime=Math.max(0,w)}
  }
  if(st.playing&&au.paused)au.play().then(()=>{if(blocked){blocked=false;renderStat()}},()=>{blocked=true;renderStat()});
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
  $('party').textContent=inP?'Party ●':'Party';
    if(inP)$('play').textContent=pst.playing?'Pause':'Play';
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
$('back10').onclick=()=>pst?act({act:'skip',by:-10}):(au.currentTime=Math.max(0,au.currentTime-10));
$('fwd10').onclick=()=>pst?act({act:'skip',by:10}):(au.currentTime=Math.min(au.duration||0,au.currentTime+10));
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
