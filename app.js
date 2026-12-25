const $=i=>document.getElementById(i);
const ICON={play:'<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>',pause:'<svg viewBox="0 0 24 24"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>'};
/* all state lives here */
let admin=false,me='',fn='',ln='',songs=[],lib={liked:[],playlists:{},recent:[]},cur=null;
let page='home',tab='all',open=null,oa=null,oal=null,signup=false;
let qmode='auto',slow=false,level='high',timer,stalled=false;
let shuffleOn=false,shufSeen=new Set(),shufKey='',hist=[],ctxList=[],selMode=false,sel=new Set(),scrubbing=false,lastSk=null,popEl=null;
let pst=null,ep='api/party/',off=0,blocked=false,lastSeek=0,busy=false,pm,unlocked=false,lastSong=null,offOk=false,minRtt=Infinity,fresh=false,warmed='';
let nowBtns=new Set(),myDevs=[],lastIdle=0,loopOn=false,upKey='',railKey='',songsVer=0,rtab='lists',pollCtl=null,pollN=7,idleSig='',actBusy=0,sharing=false;
const reduced=matchMedia('(prefers-reduced-motion:reduce)').matches;
let enterAnim=false,rowN=0,popId=null,closingNp=false;
if(typeof HTMLDialogElement!='undefined'&&!reduced){   // dialogs slide away instead of vanishing
  const show=HTMLDialogElement.prototype.showModal,shut=HTMLDialogElement.prototype.close;
  HTMLDialogElement.prototype.showModal=function(){clearTimeout(this._ct);this.classList.remove('closing');if(!this.open)show.call(this)};
  HTMLDialogElement.prototype.close=function(v){
    if(!this.open||this.classList.contains('closing'))return;
    this.classList.add('closing');clearTimeout(this._ct);
    this._ct=setTimeout(()=>{this.classList.remove('closing');shut.call(this,v)},210);
  };
}
const hue=s=>{let h=0;for(const c of s)h=(h*31+c.charCodeAt(0))%360;return h};
const cap=s=>s.charAt(0).toUpperCase()+s.slice(1);
const dispName=()=>fn||cap(me);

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

/* playback quality button: Auto -> HD -> Low */
const QL={auto:'Auto',high:'HD',low:'Low'};
try{qmode=localStorage.getItem('q')||'auto'}catch(e){}
if(!QL[qmode])qmode='auto';
function renderQ(){$('qbtn').textContent=QL[qmode];$('qbtn').setAttribute('aria-label','Playback quality: '+QL[qmode]+'. Tap to change')}
renderQ();
$('qbtn').onclick=()=>{qmode=qmode=='auto'?'high':qmode=='high'?'low':'auto';try{localStorage.setItem('q',qmode)}catch(e){}renderQ();reload()};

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
matchMedia('(min-width:900px)').addEventListener('change',()=>{railKey='';if(page=='home')drawHome();renderRail()});

async function api(p,m='GET',b,signal){
  const r=await fetch(p,{method:m,headers:b?{'Content-Type':'application/json'}:{},body:b?JSON.stringify(b):undefined,signal});
  let d={};try{d=await r.json()}catch(e){}
  if(!r.ok)throw Object.assign(new Error(d.error||'Something went wrong'),{status:r.status});
  return d;
}
function persist(){api('api/library','PUT',lib).catch(e=>{if(e.status==401)location.reload()})}
async function loadSongs(){
  songsVer++;songs=(await api('api/songs')).map(s=>({...s,c:'hsl('+hue(s.id)+' 70% 52%)',url:'song/'+s.id}));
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
async function signOut(){
  if(!confirm('Sign out of Groovy?'))return;
  try{if(pst&&!pst.solo)await api('api/party/leave','POST',{dev,name:devName});await api('api/logout','POST',{})}catch(e){}
  location.reload();
}
async function enter(){
  const info=await api('api/me');me=info.user;admin=info.admin;fn=info.fn||'';ln=info.ln||'';
  lib={liked:info.liked,playlists:info.playlists,recent:info.recent||[]};
  await loadSongs();
  $('auth').hidden=true;$('app').hidden=false;setAvatar();
  if(admin)reqLabel();
  go('home');
  if(/^#party=[A-Za-z0-9]{6}$/.test(location.hash)&&!pst){$('pcode').value=location.hash.slice(7).toUpperCase();$('party').click()}
  if(!loopOn){loopOn=true;pollLoop();setInterval(()=>{if(pst)syncAudio()},1000)}
}
function setAvatar(){$('out').textContent=me.charAt(0).toUpperCase();$('barname').textContent=dispName()}

/* pages */
function setNav(){
  $('nhome').classList.toggle('on',page=='home');
  $('nlib').classList.toggle('on',page=='lib'&&tab!='lists');
  $('nlists').classList.toggle('on',page=='lib'&&tab=='lists');
  document.querySelectorAll('[data-t]').forEach(x=>x.classList.toggle('on',x.dataset.t==tab));
  const key=page=='home'?'home':page=='lib'?'lib:'+tab:'';
  document.querySelectorAll('[data-go]').forEach(x=>{if(x.dataset.go!='party')x.classList.toggle('on',x.dataset.go==key)});
  renderCrumb();
}
const TABNAMES={all:'Songs',artists:'Artists',albums:'Albums',recent:'Recently Played',liked:'Liked Songs',lists:'Playlists'};
function renderCrumb(){
  const sub=tab=='lists'?open:tab=='artists'?oa:tab=='albums'?oal:null;
  const parts=page=='home'?['Home']:page=='profile'?['Profile']:page=='users'?['Profile','Users']:sub?[TABNAMES[tab],sub]:[TABNAMES[tab]];
  $('crumb').textContent=parts.join('  ›  ');
}
document.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>{
  const v=b.dataset.go;
  if(v=='home')go('home');else if(v=='party')$('party').click();else{selectTab(v.slice(4));go('lib')}
});
$('back').onclick=()=>{
  if(page=='lib'&&(open||oa||oal)){open=oa=oal=null;draw();return}
  go(page=='users'?'profile':'home');
};

function go(p){
  page=p;exitSel();enterAnim=true;
  ['home','lib','profile','users'].forEach(x=>$('pg'+x).hidden=x!=p);
  setNav();closeNp(false,true);scrollTo(0,0);
  if(p=='home')drawHome();else if(p=='lib')draw();else if(p=='profile')fillProfile();else if(p=='users')loadUsers();
  renderRail();
}
function selectTab(t){enterAnim=true;exitSel();tab=t;open=oa=oal=null}
document.querySelectorAll('[data-t]').forEach(b=>b.onclick=()=>{selectTab(b.dataset.t);setNav();draw()});
$('nhome').onclick=()=>go('home');
$('nlib').onclick=()=>{selectTab('all');go('lib')};
$('nlists').onclick=()=>{selectTab('lists');go('lib')};
document.addEventListener('click',e=>{  // the whole logo area is a Home button (phone top bar and desktop sidebar)
  const b=e.target.closest&&e.target.closest('.brand');
  if(b&&!$('app').hidden){e.preventDefault();go('home')}
},true);
function menuOpen(on){$('umenu').hidden=!on;$('out').setAttribute('aria-expanded',on);if(on)$('mAccount').focus()}
$('out').onclick=$('barname').onclick=e=>{e.stopPropagation();menuOpen($('umenu').hidden)};
$('mAccount').onclick=()=>{menuOpen(false);go('profile')};
$('mSignout').onclick=()=>{menuOpen(false);signOut()};
addEventListener('click',e=>{if(!$('umenu').hidden&&!e.target.closest('.acct'))menuOpen(false)});
addEventListener('keydown',e=>{if(e.key=='Escape'&&!$('umenu').hidden){menuOpen(false);$('out').focus()}});
$('q').oninput=draw;

/* home */
function btn(text,cls,fn,label){const b=document.createElement('button');b.textContent=text;b.className=cls||'';b.onclick=fn;if(label)b.setAttribute('aria-label',label);return b}
const byId=id=>songs.find(x=>x.id==id);
function toggleLike(s){const on=lib.liked.includes(s.id);lib.liked=on?lib.liked.filter(x=>x!=s.id):[...lib.liked,s.id];persist()}
function drawHero(){
  const h=$('hero'),s=lib.recent.map(byId).find(Boolean)||songs[0];
  h.hidden=!s;if(!s)return;
  $('herolbl').textContent=lib.recent.length?'Continue listening':'Start listening';
  marq($('herotitle'),s.t);marq($('heroartist'),s.as[0]);$('herocover').style.setProperty('--c',s.c);
  h.style.setProperty('--c',s.c);$('herocount').textContent=songs.length+(songs.length==1?' song':' songs')+' in your library';
  $('herolike').textContent=lib.liked.includes(s.id)?'♥':'♡';
  $('herolike').onclick=()=>{toggleLike(s);drawHero()};
  $('heroplay').onclick=()=>pick(s,lib.recent.length?lib.recent.filter(byId):[]);fitMq(h);
}
function sec(title,key,node){
  const w=document.createElement('section'),h=document.createElement('div');h.className='sec';
  const t=document.createElement('h2');t.textContent=title;
  h.append(t,btn('See all','',()=>{selectTab(key);go('lib')}));
  w.append(h,node);return w;
}
function card(text,sub,color,initial,round,fn){
  const c=btn('','hcard'+(round?' round':''),fn);
  if(enterAnim&&rowN<14){c.classList.add('enter');c.style.setProperty('--i',rowN)}rowN++;
  c.innerHTML='<span class="art"></span><b></b><small></small>';
  const a=c.querySelector('.art');a.style.setProperty('--c',color);if(initial)a.dataset.i=initial;
  marq(c.querySelector('b'),text);c.querySelector('small').textContent=sub;return c;
}
function drawHome(){
  nowBtns=new Set();rowN=0;
  $('hi').textContent='Hi, '+dispName();drawHero();
  const box=$('homebox');box.textContent='';
  const pl=document.createElement('div');pl.className='hrow';
  Object.entries(lib.playlists).forEach(([n,ids])=>pl.append(card(n,ids.length+(ids.length==1?' song':' songs'),'hsl(270 60% 50%)','♪',false,()=>{selectTab('lists');open=n;go('lib')})));
  if(!pl.children.length){pl.className='empty';pl.textContent='No playlists yet. Open Playlists to create one.'}
  const map={};songs.forEach(s=>s.as.forEach(a=>(map[a]=map[a]||[]).push(s)));
  const names=Object.keys(map).sort((a,b)=>a.localeCompare(b)),lim=matchMedia('(min-width:900px)').matches?8:20;
  const ar=document.createElement('div');ar.className='hrow';
  names.slice(0,lim).forEach(n=>ar.append(card(n,map[n].length+(map[n].length==1?' song':' songs'),map[n][0].c,n.charAt(0).toUpperCase(),true,()=>{selectTab('artists');oa=n;go('lib')})));
  if(!ar.children.length){ar.className='empty';ar.textContent='No artists yet.'}
  const aw=document.createElement('div');aw.append(ar);
  if(names.length>lim)aw.append(btn('Browse all '+names.length+' artists','pill more',()=>{selectTab('artists');go('lib')}));
  const rec=lib.recent.map(byId).filter(Boolean).slice(0,8),rw=document.createElement('div');rw.className='songs glass';
  rec.forEach(s=>rw.append(songRow(s,rec.map(x=>x.id))));
  if(!rec.length){rw.className='empty';rw.textContent='Songs you play show up here.'}
  box.append(sec('Personal playlists','lists',pl),sec('Artists','artists',aw),sec('Recently played','recent',rw));
  fitMq(box);enterAnim=false;
}

/* library */
function shown(){
  const q=$('q').value.toLowerCase(),ids=l=>l.map(byId);
  const l=tab=='liked'?ids(lib.liked):tab=='recent'?ids(lib.recent):(tab=='lists'&&open)?ids(lib.playlists[open]||[])
    :(tab=='artists'&&oa)?songs.filter(s=>s.as.includes(oa)):(tab=='albums'&&oal)?songs.filter(s=>s.al==oal):songs;
  return l.filter(s=>s&&(s.t.toLowerCase().includes(q)||s.a.toLowerCase().includes(q)||s.al.toLowerCase().includes(q)));
}
function songRow(s,ctx,plName){
  const row=document.createElement('div');row.className='row';
  if(enterAnim&&rowN<14){row.classList.add('enter');row.style.setProperty('--i',rowN)}rowN++;  // rows glide in after you open a page
  const m=btn('','main',()=>{
    if(!selMode)return pick(s,ctx);
    toggleSel(s.id);const on=sel.has(s.id),k=m.querySelector('.chk');
    row.classList.toggle('sel',on);k.classList.toggle('on',on);k.setAttribute('aria-checked',on);
  });
  m.innerHTML=(selMode?'<span class="chk" role="checkbox">✓</span>':'')+'<span class="art"></span><span class="tx"><b></b><small></small></span>';
  m.querySelector('.art').style.setProperty('--c',s.c);
  const b=m.querySelector('b');marq(b,s.t);if(cur&&cur.id==s.id)b.style.color='var(--acc)';
  marq(m.querySelector('small'),s.as[0]);
  if(selMode){
    const on=sel.has(s.id),k=m.querySelector('.chk');
    row.classList.toggle('sel',on);k.classList.toggle('on',on);k.setAttribute('aria-checked',on);
    row.append(m);return row;
  }
  const on=lib.liked.includes(s.id);
  row.append(m,...(cur&&cur.id==s.id?[nowBtn()]:[]),
    btn(on?'♥':'♡','heart ib'+(popId==s.id?' pop':''),()=>{popId=on?null:s.id;lib.liked=on?lib.liked.filter(x=>x!=s.id):[...lib.liked,s.id];persist();redraw()},(on?'Unlike ':'Like ')+s.t),
    plName?btn('✕','ico ib',()=>{lib.playlists[plName]=lib.playlists[plName].filter(x=>x!=s.id);persist();redraw()},'Remove '+s.t+' from playlist')
      :btn('＋','ico ib',()=>addDialog(s),'Add '+s.t+' to a playlist'));
  if(admin)row.append(btn('✎','ico ib',()=>editSong(s),'Edit '+s.t));
  return row;
}
const redraw=()=>{page=='home'?drawHome():draw();renderRail();popId=null};
function draw(){
  nowBtns=new Set();rowN=0;
  const box=$('list');box.textContent='';renderCrumb();renderLibHead();
  const songView=!((tab=='lists'&&!open)||(tab=='artists'&&!oa)||(tab=='albums'&&!oal));
  $('selbtn').hidden=!songView;if(!songView&&selMode)exitSel();
  if(tab=='lists'&&!open)drawLists(box);
  else if(tab=='artists'&&!oa)drawGroups(box,'artist');
  else if(tab=='albums'&&!oal)drawGroups(box,'album');
  else{
    const sub=tab=='lists'?open:tab=='artists'?oa:tab=='albums'?oal:null;
    if(sub){
      const h=document.createElement('div');h.className='row';
      const t=document.createElement('b');t.textContent=sub;t.style.cssText='flex:1;font-size:1.2rem';
      h.append(btn('←','ico ib',()=>{open=oa=oal=null;draw()},'Back'),t);
      if(tab=='lists')h.append(dots(open));
      box.append(h);
    }
    const l=shown(),ctx=l.map(x=>x.id),wrap=document.createElement('div');wrap.className='songs glass';
    const group=tab=='all'&&!$('q').value;let last=null;
    l.forEach(s=>{if(group&&s.as[0]!=last){last=s.as[0];const g=document.createElement('div');g.className='grp';g.textContent=last;wrap.append(g)}wrap.append(songRow(s,ctx,tab=='lists'?open:null))});
    box.append(wrap);
    if(!l.length){const p=document.createElement('p');p.className='empty';
      p.textContent=$('q').value?'No songs match your search.':tab=='liked'?'Tap a heart to save songs here.':tab=='recent'?'Songs you play show up here.':sub?'Nothing here yet.':'No songs yet. Add music files to the Music folder, then reload.';box.append(p)}
  }
  fitMq(box);enterAnim=false;
}
function renderLibHead(){  // big title + one-line summary at the top of the Library (phone)
  const sub=tab=='lists'?open:tab=='artists'?oa:tab=='albums'?oal:null;
  $('libhead').hidden=!!sub;if(sub)return;
  const artists=new Set(songs.flatMap(x=>x.as)).size,albums=new Set(songs.filter(x=>x.al).map(x=>x.al)).size;
  const t={all:['Songs',songs.length+' songs · '+artists+' artists'],artists:['Artists',artists+' artists'],albums:['Albums',albums+' albums'],recent:['Recently played',lib.recent.length+' songs'],liked:['Liked songs',lib.liked.length+' songs'],lists:['Playlists',Object.keys(lib.playlists).length+' playlists']}[tab];
  $('libtitle').textContent=t[0];$('libsub').textContent=t[1];
}
function drawGroups(box,kind){  // artists or albums
  const q=$('q').value.toLowerCase(),map={};
  songs.forEach(s=>{if(kind=='artist')s.as.forEach(a=>(map[a]=map[a]||[]).push(s));else if(s.al)(map[s.al]=map[s.al]||[]).push(s)});
  const names=Object.keys(map).filter(n=>n.toLowerCase().includes(q)).sort((a,b)=>a.localeCompare(b));
  const g=document.createElement('div');g.className='agrid';
  names.forEach(n=>{
    const c=btn('','acard'+(kind=='album'?' sq':''),()=>{if(kind=='artist')oa=n;else oal=n;draw()});
    c.innerHTML='<span class="art"></span><b></b><small></small>';
    const a=c.querySelector('.art');a.style.setProperty('--c',map[n][0].c);a.dataset.i=n.charAt(0).toUpperCase();
    marq(c.querySelector('b'),n);
    const by=kind=='album'?[...new Set(map[n].map(s=>s.as[0]))].slice(0,2).join(', ')+' • ':'';
    c.querySelector('small').textContent=by+map[n].length+(map[n].length==1?' song':' songs');
    g.append(c);
  });
  box.append(g);
  if(!names.length){const p=document.createElement('p');p.className='empty';p.textContent=kind=='album'?'No albums yet. The admin can add an album name to a song with the ✎ button.':'No artists found.';box.append(p)}
}
function drawLists(box){
  const f=document.createElement('div');f.className='row';
  const i=document.createElement('input');i.className='field';i.maxLength=40;i.placeholder='New playlist name';i.style.margin=0;
  f.append(i,btn('Create','pill',()=>make(i.value)));box.append(f);
  const wrap=document.createElement('div');wrap.className='songs glass';
  Object.entries(lib.playlists).forEach(([n,ids])=>{
    const row=document.createElement('div');row.className='row';
    const m=btn('','main',()=>{open=n;draw()});
    m.innerHTML='<span class="art" style="--c:hsl(270 60% 50%)"></span><span class="tx"><b></b><small></small></span>';
    marq(m.querySelector('b'),n);m.querySelector('small').textContent=ids.length+(ids.length==1?' song':' songs');
    row.append(m,dots(n));wrap.append(row);
  });
  box.append(wrap);
}
/* small three-dot menu (used for playlists) */
function closePop(){if(popEl){popEl.remove();popEl=null}}
function popMenu(anchor,items,key){
  closePop();
  const m=document.createElement('div');m.className='menu pop';m.setAttribute('role','menu');m.dataset.for=key;
  items.forEach(it=>{const b=btn(it.label,it.danger?'danger':'',()=>{closePop();it.fn()});b.setAttribute('role','menuitem');m.append(b)});
  document.body.append(m);popEl=m;
  const r=anchor.getBoundingClientRect();
  m.style.top=Math.max(8,Math.min(r.bottom+6,innerHeight-(m.offsetHeight||60)-8))+'px';  // stay on screen
  m.style.right=Math.max(8,innerWidth-r.right)+'px';
  const first=m.querySelector('button');if(first)first.focus();
}
function dots(n){
  const b=btn('⋮','ico ib',e=>{
    e.stopPropagation();
    const was=popEl&&popEl.dataset.for==n;closePop();
    if(!was)popMenu(b,[{label:'Delete playlist',danger:true,fn:()=>deletePlaylist(n)}],n);
  },'Playlist options');
  b.setAttribute('aria-haspopup','menu');return b;
}
function deletePlaylist(n){
  if(!confirm('Delete playlist "'+n+'"? The songs stay in your library.'))return;
  delete lib.playlists[n];if(open==n)open=null;persist();redraw();
}
addEventListener('click',e=>{if(popEl&&!e.target.closest('.pop'))closePop()});
addEventListener('scroll',closePop,true);
function toast(t){const e=$('toast');e.textContent=t;e.hidden=false;clearTimeout(toast.t);toast.t=setTimeout(()=>{e.hidden=true},3000)}

/* select several songs */
function exitSel(){selMode=false;sel=new Set();$('selbar').hidden=true;$('selbtn').textContent='Select'}
function setSel(on){
  if(!on)exitSel();else{selMode=true;sel=new Set();$('selbar').hidden=false;$('selbtn').textContent='Cancel';updSel()}
  draw();
}
function updSel(){
  $('selcount').textContent=sel.size?sel.size+' selected':'Select songs';
  $('seladd').disabled=!sel.size;
  const l=shown();$('selall').textContent=l.length&&l.every(x=>sel.has(x.id))?'None':'All';
}
function toggleSel(id){sel.has(id)?sel.delete(id):sel.add(id);updSel()}
$('selbtn').onclick=()=>setSel(!selMode);
$('selcancel').onclick=()=>setSel(false);
$('selall').onclick=()=>{const l=shown(),all=l.length&&l.every(x=>sel.has(x.id));l.forEach(x=>all?sel.delete(x.id):sel.add(x.id));updSel();draw()};
$('seladd').onclick=()=>{
  if(!sel.size)return;
  const ids=[...sel];$('mtitle').textContent='Add '+ids.length+(ids.length==1?' song':' songs')+' to…';
  const box=$('mlist');box.textContent='';
  Object.entries(lib.playlists).forEach(([n,l])=>{
    const b=btn(n+'  ·  '+l.length,'pill',()=>addMany(n,ids));
    b.style.cssText='width:100%;margin-bottom:6px;justify-content:flex-start';box.append(b);
  });
  $('mnew').value='';$('mdlg').showModal();
};
$('mcreate').onclick=()=>{const n=make($('mnew').value);if(n)addMany(n,[...sel])};
$('mclose').onclick=()=>$('mdlg').close();
function addMany(name,ids){
  const have=new Set(lib.playlists[name]||[]),add=ids.filter(i=>!have.has(i));
  lib.playlists[name]=[...(lib.playlists[name]||[]),...add];persist();
  $('mdlg').close();
  toast('Added '+add.length+(add.length==1?' song':' songs')+' to '+name+(ids.length>add.length?' ('+(ids.length-add.length)+' already there)':''));
  setSel(false);
}
function make(name){
  name=name.trim();if(!name||name.startsWith('__'))return false;
  if(Object.keys(lib.playlists).length>=50){alert('Limit of 50 playlists reached');return false}
  lib.playlists[name]=lib.playlists[name]||[];persist();draw();return name;
}
function addDialog(s){
  const d=$('dlg'),box=$('dlist');$('dtitle').textContent='Add "'+s.t+'" to…';
  const fill=()=>{box.textContent='';
    if(pst){const q=btn('+ Play queue','pill',()=>{act({act:'queue',id:s.id});d.close()});q.style.cssText='width:100%;margin-bottom:6px;justify-content:flex-start';box.append(q)}
    Object.entries(lib.playlists).forEach(([n,ids])=>{
      const on=ids.includes(s.id);
      const b=btn((on?'✓ ':'')+n,'pill',()=>{lib.playlists[n]=on?ids.filter(x=>x!=s.id):[...ids,s.id];persist();fill();redraw()});
      b.style.cssText='width:100%;margin-bottom:6px;justify-content:flex-start';box.append(b);
    })};
  fill();$('newname').value='';
  $('create').onclick=()=>{const n=make($('newname').value);if(n){lib.playlists[n].push(s.id);persist();$('newname').value='';fill();redraw()}};
  d.showModal();
}
$('close').onclick=()=>$('dlg').close();
function noteRecent(id){if(lib.recent[0]==id)return;lib.recent=[id,...lib.recent.filter(x=>x!=id)].slice(0,30);persist()}

/* admin: edit a song's name, artists and album */
function editSong(s){
  $('edtitle').value=s.t;$('edartists').value=s.a;$('edalbum').value=s.al;$('edmsg').textContent='';
  const send=async body=>{
    $('edmsg').textContent='';
    try{await api('api/songs/edit','POST',{id:s.id,...body});await loadSongs();showNow.id=null;if(cur)showNow(cur);redraw();$('edlg').close()}
    catch(e){$('edmsg').textContent=e.message}
  };
  $('edsave').onclick=()=>send({title:$('edtitle').value,artists:$('edartists').value,album:$('edalbum').value});
  $('edreset').onclick=()=>send({reset:true});
  $('edlg').showModal();
}
$('edclose').onclick=()=>$('edlg').close();

/* song requests */
async function reqLabel(){try{const n=(await api('api/requests')).filter(r=>!r.done).length;$('req').dataset.n=n||''}catch(e){}}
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

/* profile page */
function fillProfile(){
  $('bigav').textContent=me.charAt(0).toUpperCase();$('pfname').textContent=((fn+' '+ln).trim())||cap(me);$('pfuser').textContent='@'+me+(admin?' · admin':'');
  $('pfirst').value=fn;$('plast').value=ln;$('puser').value=me;$('pfmsg').textContent='';$('pwmsg').textContent='';$('manage').hidden=!admin;
}
const note=(id,t,ok)=>{const e=$(id);e.style.color=ok?'var(--soft)':'var(--acc)';e.textContent=t};
$('pform').onsubmit=async e=>{
  e.preventDefault();
  try{
    const r=await api('api/profile','POST',{first:$('pfirst').value,last:$('plast').value,username:$('puser').value});
    fn=$('pfirst').value.trim();ln=$('plast').value.trim();me=r.username;setAvatar();fillProfile();note('pfmsg','Saved',true);
  }catch(err){note('pfmsg',err.message)}
};
$('pwform').onsubmit=async e=>{
  e.preventDefault();
  try{await api('api/password','POST',{current:$('pwcur').value,new:$('pwnew').value});$('pwcur').value='';$('pwnew').value='';note('pwmsg','Password changed. Your other devices were signed out.',true)}
  catch(err){note('pwmsg',err.message)}
};
$('signout').onclick=signOut;
$('manage').onclick=()=>go('users');
$('uback').onclick=()=>go('profile');

/* admin: manage users */
let resetFor='';
async function loadUsers(){
  $('umsg').textContent='';
  try{renderUsers(await api('api/admin/users'))}catch(e){note('umsg',e.message)}
}
function renderUsers(list){
  const box=$('ulist');box.textContent='';
  const day=t=>t?new Date(t*1000).toLocaleDateString():'never';
  list.forEach(u=>{
    const c=document.createElement('div');c.className='ucard';
    const h=document.createElement('b');h.textContent=u.u;
    if(u.u==me){const t=document.createElement('span');t.className='tag';t.textContent='you';h.append(t)}
    if(u.disabled){const t=document.createElement('span');t.className='tag';t.style.background='#ff6b6b';t.textContent='suspended';h.append(t)}
    const s=document.createElement('small');
    s.textContent=((u.fn+' '+u.ln).trim()||'No name set')+' · joined '+day(u.created)+' · last sign-in '+day(u.seen)+' · '+u.playlists+(u.playlists==1?' playlist':' playlists');
    c.append(h,s);
    if(u.u!=me){
      const a=document.createElement('div');a.className='acts';
      const doit=async(action,extra)=>{try{await api('api/admin/user','POST',{user:u.u,action,...extra});loadUsers()}catch(e){note('umsg',e.message)}};
      a.append(
        btn('Reset password','pill',()=>{resetFor=u.u;$('uttl').textContent='Reset password for '+u.u;$('upw').value='';$('udmsg').textContent='';$('udlg').showModal()}),
        btn(u.disabled?'Activate':'Suspend','pill',()=>doit(u.disabled?'enable':'disable')),
        btn('Delete','pill danger',()=>{if(confirm('Delete '+u.u+' and their playlists? This cannot be undone.'))doit('delete')}));
      c.append(a);
    }
    box.append(c);
  });
}
$('usave').onclick=async()=>{
  try{await api('api/admin/user','POST',{user:resetFor,action:'reset',password:$('upw').value});$('udlg').close();note('umsg','Password updated for '+resetFor,true)}
  catch(e){note('udmsg',e.message)}
};
$('uclose').onclick=()=>$('udlg').close();

/* playback */
const au=$('au'),fmt=t=>isFinite(t)?Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0'):'0:00';
function paintNow(b){const on=playingNow();b.innerHTML=on?ICON.pause:ICON.play;b.setAttribute('aria-label',on?'Pause this song':'Play this song')}
function nowBtn(){const b=btn('','nowbtn',e=>{e.stopPropagation();playPause()});nowBtns.add(b);paintNow(b);return b}
const durText=(pos,dur)=>isFinite(dur)&&dur>0?(phone()?'-'+fmt(Math.max(0,dur-pos)):fmt(dur)):'0:00';  // phones show the time left
const setP=v=>{$('seekwrap').style.setProperty('--p',v);$('seek').style.setProperty('--p',v)};
function setPlay(on){$('np').classList.toggle('is-playing',!!on);nowBtns.forEach(paintNow);$('play').innerHTML=on?ICON.pause:ICON.play;$('play').setAttribute('aria-label',on?'Pause':'Play')}
function pickLevel(){const n=navigator.connection;return qmode!='auto'?qmode:(slow||(n&&(n.saveData||n.downlink<1.5)))?'low':'high'}
function source(s){clearTimeout(timer);level=pickLevel();return s.url+(level=='low'?'?q=low':'')}
function reload(){
  if(!cur||(pst&&!isPlayer(pst)))return;
  const at=au.currentTime,go=!au.paused;
  au.src=source(cur);
  au.addEventListener('loadedmetadata',()=>{au.currentTime=at},{once:true});
  if(go)au.play().catch(()=>{});
}
function showNow(s){
  if(showNow.id==s.id&&!$('np').hidden)return;showNow.id=s.id;
  $('np').hidden=false;marq($('title'),s.t);marq($('artist'),s.a);marq($('album'),s.al);$('album').hidden=!s.al;
  marq($('title2'),s.t);marq($('artist2'),s.a);marq($('album2'),s.al);$('album2').hidden=!s.al;
  $('art').style.setProperty('--c',s.c);$('np').style.setProperty('--c',s.c);fitMq($('np'));
  if(typeof MediaMetadata!='undefined'&&'mediaSession' in navigator){try{navigator.mediaSession.metadata=new MediaMetadata({title:s.t,artist:s.a,album:s.al||'Groovy'})}catch(e){}}
}
function load(s,go){
  cur=s;shufSeen.add(s.id);au.src=source(s);showNow(s);
  if(go){au.play().catch(()=>{});noteRecent(s.id);shareNow()}
  redraw();renderUpNext();
}
const shuf=a=>{for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a};
const pool=()=>ctxList.length?ctxList:songs.map(x=>x.id);
function pick(s,ctx){
  if(cur&&cur.id==s.id&&!au.ended)return playPause();  // tapping the song that is already loaded pauses or resumes it
  ctxList=ctx&&ctx.length?ctx:songs.map(x=>x.id);
  if(pst)return act({act:'set',id:s.id,list:pst.shuffle?ctxList:undefined});
  const key=ctxList.join(',');if(key!=shufKey){shufKey=key;shufSeen=new Set()}  // a different list starts a new shuffle round
  if(shuffleOn&&cur&&cur.id!=s.id)hist.push(cur.id);
  load(s,true);
}
/* Shuffle: 1) every song of the list you are in, once each; 2) then random songs from the whole library;
   3) when everything has played, start over. Never the same song twice in a row. */
function nextShuffle(){
  const all=songs.map(x=>x.id),here=cur&&cur.id;
  const fresh=ids=>ids.filter(i=>i!=here&&!shufSeen.has(i));
  let c=fresh(pool());
  if(!c.length)c=fresh(all);
  if(!c.length){shufSeen=new Set(here?[here]:[]);c=all.filter(i=>i!=here)}
  if(!c.length)c=all;
  return c[Math.floor(Math.random()*c.length)];
}
function step(d){
  if(pst){act({act:d>0?'next':'prev'});return}
  const l=pool();if(!l.length)return;
  if(d<0&&au.currentTime>3){au.currentTime=0;return}
  let id;
  if(shuffleOn){
    if(d<0){id=hist.pop();if(!id){au.currentTime=0;return}}
    else{id=nextShuffle();if(cur)hist=[...hist,cur.id].slice(-50)}
  }else{const i=l.indexOf(cur&&cur.id);id=l[i<0?0:(i+d+l.length)%l.length]}
  const s=byId(id);if(s)load(s,true);
}
function renderShuf(){const on=pst?pst.shuffle:shuffleOn;$('shuf').classList.toggle('on',on);$('shuf').setAttribute('aria-pressed',on)}
$('shuf').onclick=()=>{
  if(pst)return act({act:'shuffle',on:!pst.shuffle,list:pool()});
  shuffleOn=!shuffleOn;shufSeen=new Set(cur?[cur.id]:[]);hist=[];renderShuf();renderUpNext();
};
const playPause=()=>{if(pst)return act({act:pst.playing?'pause':'play'});cur&&(au.paused?au.play():au.pause())};
$('play').onclick=playPause;
if('mediaSession' in navigator){
  const h=(a,f)=>{try{navigator.mediaSession.setActionHandler(a,f)}catch(e){}};
  h('play',()=>{if(!playingNow())playPause()});h('pause',()=>{if(playingNow())playPause()});
  h('previoustrack',()=>step(-1));h('nexttrack',()=>step(1));
  h('seekbackward',()=>$('back10').onclick());h('seekforward',()=>$('fwd10').onclick());
}
$('prev').onclick=()=>step(-1);
$('next').onclick=()=>step(1);
$('back10').onclick=()=>pst?skipBy(-10):(au.currentTime=Math.max(0,au.currentTime-10));
$('fwd10').onclick=()=>pst?skipBy(10):(au.currentTime=Math.min(au.duration||0,au.currentTime+10));
au.onplay=au.onpause=()=>{setPlay(pst?pst.playing:!au.paused);renderRail()};
au.onended=()=>{
  if((au.getAttribute('src')||'').startsWith('data:'))return;  // the silent "unlock" clip is not a song
  if(pst){if(isPlayer(pst)&&cur&&!fresh)act({act:'ended',sid:cur.id});return}
  if(!stalled)slow=false;stalled=false;step(1);
};
au.onerror=()=>{fresh=false;if(pst&&isPlayer(pst))cur=null};
au.onwaiting=()=>{clearTimeout(timer);if(qmode=='auto'&&level=='high'&&!au.seeking)timer=setTimeout(()=>{slow=stalled=true;reload()},3000)};
au.onplaying=()=>clearTimeout(timer);
au.addEventListener('pause',()=>clearTimeout(timer));
au.ontimeupdate=au.onloadedmetadata=()=>{
  if(scrubbing)return;
  $('cur').textContent=fmt(au.currentTime);$('dur').textContent=durText(au.currentTime,au.duration);
  const p=au.currentTime/au.duration*1000||0;setP(p/10+'%');$('seek').value=p;$('prog').firstElementChild.style.width=p/10+'%';
};
// While you drag the bar we only move the bar and the clock; the song jumps once, when you let go.
// (Seeking on every tiny movement used to start dozens of downloads, which made it slow.)
const trackLen=()=>pst?(pst.dur||au.duration):au.duration;
$('seek').oninput=e=>{
  const d=trackLen();if(!d)return;
  scrubbing=true;$('seekwrap').classList.add('drag');$('cur').textContent=fmt(e.target.value/1000*d);$('dur').textContent=durText(e.target.value/1000*d,d);setP(e.target.value/10+'%');
};
$('seek').onchange=e=>{
  scrubbing=false;$('seekwrap').classList.remove('drag');
  const d=trackLen();if(!d)return;
  const t=e.target.value/1000*d;
  if(!pst){au.currentTime=t;return}
  seekTo(t);
};
function seekTo(t){  // on the playing phone the jump is immediate; the server tells everyone else
  if(isPlayer(pst)){au.currentTime=t;lastSeek=Date.now()}
  pst.pos=t;pst.ts=(Date.now()+off)/1000;
  act({act:'seek',pos:t});
}
function skipBy(by){
  const d=pst.dur||au.duration||1e9,t=Math.max(0,Math.min(wantNow()+by,d-0.2));
  if(isPlayer(pst)){au.currentTime=t;lastSeek=Date.now()}
  pst.pos=t;pst.ts=(Date.now()+off)/1000;
  act({act:'skip',by});
}

/* desktop right panel: now playing card + Playlists / Albums / Up next */
const playingNow=()=>pst?pst.playing:!au.paused;
const featSong=()=>cur||lib.recent.map(byId).find(Boolean)||songs[0];
function renderUpNext(){renderRail()}
function ritem(art,title,sub,right,fn){
  const b=btn('','ritem',fn);b.innerHTML='<span class="art"></span><span class="tx"><b></b><small></small></span><small></small>';
  b.querySelector('.art').style.setProperty('--c',art);marq(b.querySelector('b'),title);
  b.querySelector('.tx small').textContent=sub;b.querySelector(':scope>small').textContent=right;return b;
}
function renderRail(){
  const rail=$('rail');if(getComputedStyle(rail).display=='none')return;
  const s=featSong(),sh=pst?pst.shuffle:shuffleOn;
  let up=[];
  if(pst)up=pst.queue.slice(0,8);
  else if(!shuffleOn&&cur){const l=pool(),i=l.indexOf(cur.id);up=i<0?[]:l.slice(i+1,i+9)}
  const key=[s&&s.id,s&&s.t,s&&s.a,playingNow(),s&&lib.liked.includes(s.id),rtab,Object.keys(lib.playlists).join('|'),sh,up.join(','),songsVer].join('~');
  if(key==railKey)return;railKey=key;
  if(s){
    $('featcover').style.setProperty('--c',s.c);marq($('feattitle'),s.t);marq($('featsub'),s.a);marq($('featalb'),s.al);$('featalb').hidden=!s.al;
    $('featheart').textContent=lib.liked.includes(s.id)?'♥':'♡';
  }
  $('featplay').innerHTML=playingNow()?ICON.pause:ICON.play;
  $('feat').classList.toggle('playing',playingNow());
  document.querySelectorAll('[data-r]').forEach(x=>x.classList.toggle('on',x.dataset.r==rtab));
  const box=$('rbody');box.textContent='';
  if(rtab=='lists'){
    Object.entries(lib.playlists).forEach(([n,ids])=>box.append(ritem('hsl(270 60% 50%)',n,ids.length+(ids.length==1?' song':' songs'),'',()=>{selectTab('lists');open=n;go('lib')})));
    if(!box.children.length)box.textContent='No playlists yet.';
  }else if(rtab=='albums'){
    const map={};songs.forEach(x=>{if(x.al)(map[x.al]=map[x.al]||[]).push(x)});
    Object.keys(map).sort((a,b)=>a.localeCompare(b)).forEach(n=>box.append(ritem(map[n][0].c,n,map[n][0].as[0],map[n].length+(map[n].length==1?' song':' songs'),()=>{selectTab('albums');oal=n;go('lib')})));
    if(!box.children.length)box.textContent='No albums yet.';
  }else{
    up.map(byId).filter(Boolean).forEach(x=>box.append(ritem(x.c,x.t,x.as[0],'',()=>pick(x,up))));
    if(!box.children.length)box.textContent=sh?'Shuffle is on: the next song is a surprise.':'Nothing queued.';
  }
  fitMq(rail);
}
document.querySelectorAll('[data-r]').forEach(b=>b.onclick=()=>{rtab=b.dataset.r;railKey='';renderRail()});
$('featplay').onclick=()=>{if(cur||pst)return $('play').click();const s=featSong();if(s)pick(s,[])};
$('featheart').onclick=()=>{const s=featSong();if(s){toggleLike(s);redraw()}};
$('featdev').onclick=()=>$('devbtn').click();
$('devbtn2').onclick=()=>$('devbtn').click();
addEventListener('resize',()=>{railKey='';renderRail()});

/* volume (desktop) and Shuffle Play */
let vol=100;try{const v=localStorage.getItem('vol');vol=v===null?100:+v}catch(e){}
function setVol(v){vol=v;au.volume=v/100;$('vol').value=v;$('vol').style.setProperty('--p',v+'%');try{localStorage.setItem('vol',v)}catch(e){}}
$('vol').oninput=e=>setVol(+e.target.value);setVol(vol);
$('shufplay').onclick=()=>{
  const l=shown();if(!l.length)return;
  ctxList=l.map(x=>x.id);const s=l[Math.floor(Math.random()*l.length)];
  if(pst){act({act:'shuffle',on:true,list:ctxList});act({act:'set',id:s.id,list:ctxList})}
  else{shuffleOn=true;shufKey=ctxList.join(',');shufSeen=new Set();hist=[];renderShuf();load(s,true)}
};

/* full-screen player on phones: swipe down or Back to close */
const phone=()=>matchMedia('(max-width:899px)').matches;
const npEl=$('np');
function openNp(){
  if(!phone()||npEl.classList.contains('ex'))return;
  npEl.classList.add('ex');document.documentElement.classList.add('np-open');
  history.pushState({np:1},'');requestAnimationFrame(()=>fitMq(npEl));
}
function closeNp(fromPop,instant){
  if(!npEl.classList.contains('ex')||closingNp)return;
  document.documentElement.classList.remove('np-open');
  if(!fromPop&&history.state&&history.state.np)history.back();
  const done=()=>{npEl.classList.remove('ex','closing');npEl.style.transform='';npEl.style.transition='';closingNp=false;requestAnimationFrame(()=>fitMq(npEl))};
  if(instant||reduced){done();return}
  closingNp=true;
  if(npEl.style.transform){npEl.style.transition='transform .3s var(--spring)';npEl.style.transform='translateY(100%)'}  // you dragged it: carry on from where your finger let go
  else npEl.classList.add('closing');
  setTimeout(done,300);
}
$('npmain').onclick=openNp;
$('npx').onclick=()=>closeNp();
addEventListener('popstate',()=>closeNp(true));
addEventListener('keydown',e=>{if(e.key=='Escape'){closeNp();closePop()}});
let ty=0,dy=0,dragging=false;
npEl.addEventListener('touchstart',e=>{dragging=npEl.classList.contains('ex')&&!e.target.closest('input[type=range]');ty=e.touches[0].clientY;dy=0},{passive:true});
npEl.addEventListener('touchmove',e=>{
  if(!dragging)return;
  dy=e.touches[0].clientY-ty;
  if(dy>0){e.preventDefault();npEl.style.transition='none';npEl.style.transform='translateY('+dy+'px)'}
},{passive:false});
npEl.addEventListener('touchend',()=>{
  if(!dragging)return;dragging=false;
  npEl.style.transition='transform .3s var(--spring)';
  if(dy>110)closeNp();else npEl.style.transform='';
  dy=0;setTimeout(()=>{if(!closingNp)npEl.style.transition=''},320);
});

/* devices, listening parties and "play on a device" (one shared state machine) */
const dev=(()=>{let d='';try{d=localStorage.getItem('dev')||''}catch(e){}
  if(!d){d=Array.from(crypto.getRandomValues(new Uint8Array(8)),b=>b.toString(16).padStart(2,'0')).join('');try{localStorage.setItem('dev',d)}catch(e){}}return d})();
const ua=navigator.userAgent;
const devName=/iPhone/.test(ua)?'iPhone':/iPad/.test(ua)?'iPad':/Android/.test(ua)?(/Mobile/.test(ua)?'Android phone':'Android tablet'):/Windows/.test(ua)?'Windows PC':/Mac/.test(ua)?'Mac':/Linux/.test(ua)?'Linux PC':'Browser';
const myKey=()=>me+':'+dev;
const isPlayer=st=>!!st&&(st.mode=='all'||st.player==myKey());  // all-devices mode: every phone plays
const wantNow=()=>pst.pos+(pst.playing?(Date.now()+off)/1000-pst.ts:0);
const songTitle=id=>(byId(id)||{}).t||'Unknown song';
const act=a=>psync(a);
const dmsg=t=>{$('pmsg').textContent=t||''};
const devLabel=d=>(d.user==me?'Your ':d.user+"'s ")+d.name;
function pmsg(t){const el=$('pstat');el.hidden=false;el.textContent=t;clearTimeout(pm);pm=setTimeout(renderStat,4000)}
function unlock(){  // lets this browser (iPhones especially) start audio later without another tap
  if(unlocked||au.getAttribute('src'))return;  // never interrupt a song that is loaded or playing
  unlocked=true;
  au.src='data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';
  au.play().catch(()=>{});
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
/* Phones keep one request open (up to 4 s) and get the answer the moment something changes,
   so switching devices, pausing from another phone, etc. show up almost instantly. */
async function pollLoop(){
  for(;;){
    const t=Date.now();
    try{pollN++;if(pst)await psync(null,pollN%8!=0);else await idle(pollN%8!=0)}
    catch(e){await sleep(2000)}
    if(Date.now()-t<200)await sleep(300);
  }
}
async function idle(wait){  // not in a party or remote session: report this device and look for a session
  lastIdle=Date.now();
  const t0=Date.now(),ctl=pollCtl=new AbortController(),body={dev,name:devName,low:pickLevel()=='low'};
  if(wait&&idleSig){body.wait=4;body.sig=idleSig}
  try{
    const r=await api('api/session/sync','POST',body,ctl.signal);
    if(pst)return;
    idleSig=r.sig;myDevs=r.devices;
    if(r.party){
      try{const st=await api('api/party/sync','POST',{dev,name:devName,low:pickLevel()=='low'});off=st.now*1000-Date.now();beginState(st,'api/party/');return}catch(e){}
    }
    if(r.session){off=r.now*1000-(t0+Date.now())/2;beginState(r.session,'api/session/')}
    else await shareNow();  // share what is playing so other devices can see and control it
    if($('ddlg').open)renderDevices();
  }catch(e){if(e.name=='AbortError')return;if(e.status==401)location.reload();throw e}
}
async function shareNow(){
  if(sharing||pst||!cur||myDevs.length<2)return;
  sharing=true;try{await startSession(myKey())}catch(e){}finally{sharing=false}
}
async function psync(a,wait){
  if(busy&&!a)return;busy=true;
  const body={dev,name:devName,low:pickLevel()=='low'};
  if(a){body.do=a;actBusy++}
  if(wait&&pst&&pst.sig){body.wait=4;body.sig=pst.sig}
  if(pst&&cur&&isPlayer(pst)&&cur.id==pst.song&&isFinite(au.duration)){body.sid=cur.id;body.dur=au.duration}
  const t0=Date.now(),was=ep,ctl=a?null:(pollCtl=new AbortController());
  try{
    const r=await api(ep+'sync','POST',body,ctl&&ctl.signal);
    if(ep!=was)return;
    const solo=ep=='api/session/',st=solo?r.session:r;
    if(solo)myDevs=r.devices;
    if(!st){partyGone('');return}
    if(!a&&actBusy>0)return;  // an action is on its way and its answer will be newer
    if(!body.wait){  // waiting requests are useless for clock sync; quick ones are not
      const t1=Date.now(),rtt=t1-t0,o=st.now*1000-(t0+t1)/2;
      if(!offOk||rtt<=minRtt+60){off=offOk?off*0.6+o*0.4:o;offOk=true}
      minRtt=Math.min(rtt,minRtt*1.01);
    }
    apply(st);
  }catch(e){
    if(e.name=='AbortError')return;
    if(e.status==404)partyGone(ep=='api/party/'?'The party ended':'');
    else if(a)pmsg(e.message);
    else throw e;
  }finally{busy=false;if(a)actBusy--}
}
function beginState(st,base){
  if(pollCtl)pollCtl.abort();
  ep=base;pst=null;lastSong=null;lastSk=null;offOk=false;minRtt=Infinity;fresh=false;warmed='';upKey='';railKey='';idleSig='';pollN=7;apply(st);dmsg('');
}
function partyGone(msg){
  const was=!!pst;if(pollCtl)pollCtl.abort();pst=null;idleSig='';pollN=7;
  au.pause();au.removeAttribute('src');au.load();cur=null;unlocked=false;fresh=false;
  setPlay(false);$('np').hidden=true;closeNp();
  renderParty();renderShuf();redraw();
  if(was&&msg)pmsg(msg);
  lastIdle=0;
}
function warmNext(){  // convert the next song's low-quality copy ahead of time so there is no gap
  const id=pst.queue[0];if(!id||id==warmed||pickLevel()!='low')return;
  warmed=id;const n=byId(id);
  if(n)fetch(n.url+'?q=low',{headers:{Range:'bytes=0-1'}}).catch(()=>{});
}
function apply(st){
  if(pst&&st.now<pst.now)return;
  pst=st;renderParty();
  const s=byId(st.song);
  if(!s){if(!au.paused)au.pause();return}
  showNow(s);
  if(lastSong!=s.id){lastSong=s.id;noteRecent(s.id);redraw()}
  syncAudio();
}
function syncAudio(){  // makes THIS device's audio match the shared state (runs on every update and once a second)
  const st=pst;if(!st)return;
  const s=byId(st.song);if(!s)return;
  if(!isPlayer(st)){
    fresh=false;
    if(au.getAttribute('src')){au.pause();au.removeAttribute('src');au.load()}
    cur=s;const w=Math.min(wantNow(),st.dur||1e9);
    $('cur').textContent=fmt(w);$('dur').textContent=durText(w,st.dur||0);
    if(!scrubbing){const p=st.dur?w/st.dur*1000:0;setP(p/10+'%');$('seek').value=p;$('prog').firstElementChild.style.width=p/10+'%'}
    return;
  }
  const jump=lastSk!==null&&st.sk!==lastSk;lastSk=st.sk;
  warmNext();
  const src=au.getAttribute('src');
  if(!cur||cur.id!=s.id||!src||src.startsWith('data:')){
    cur=s;fresh=true;au.src=source(s);
    // start playing only AFTER jumping to the right spot, so the opening seconds never repeat
    au.addEventListener('loadedmetadata',()=>{
      fresh=false;if(!pst||!isPlayer(pst))return;
      au.currentTime=Math.max(0,wantNow());au.playbackRate=1;
      if(pst.playing)au.play().then(()=>{if(blocked){blocked=false;renderStat()}},()=>{blocked=true;renderStat()});
    },{once:true});
    return;
  }
  if(fresh)return;
  if(au.readyState>=1&&!au.ended){
    const err=wantNow()-au.currentTime;  // small drift: nudge the speed; big drift: jump
    if((jump&&Math.abs(err)>0.5)||(Math.abs(err)>2.5&&Date.now()-lastSeek>4000)){lastSeek=Date.now();au.currentTime=Math.max(0,wantNow());au.playbackRate=1}
    else au.playbackRate=Math.abs(err)>0.25?(err>0?1.05:0.95):1;
  }
  if(au.ended&&st.playing&&wantNow()<(au.duration||0)-1.5){au.currentTime=Math.max(0,wantNow());lastSeek=Date.now()}  // play again after the end (same song picked again, or Play pressed at the end)
  if(st.playing&&au.paused&&!au.ended)au.play().then(()=>{if(blocked){blocked=false;renderStat()}},()=>{blocked=true;renderStat()});
  else if(!st.playing&&!au.paused)au.pause();
}
function setMode(m){  // party: every phone plays ('all') or only the chosen one ('one')
  if(!pst||pst.solo||pst.mode==m)return;
  pst.mode=m;renderParty();syncAudio();act({act:'mode',value:m});
}
$('pmall').onclick=()=>setMode('all');
$('pmone').onclick=()=>setMode('one');
function switchTo(id){  // happens on screen right away; the server confirms a moment later
  if(!pst)return;
  pst.player=id;if(!pst.solo)pst.mode='one';renderParty();syncAudio();
  act({act:'device',dev:id});
}
function renderStat(){
  const el=$('pstat');
  if(!pst){el.hidden=true;$('unblock').hidden=true;return}
  const d=pst.devices.find(x=>x.id==pst.player);
  if(pst.solo){
    el.hidden=pst.player==myKey();
    el.textContent='Playing on '+(d?devLabel(d):'another device');
  }else{
    el.hidden=false;
    const where=pst.mode=='all'?'all devices':(d?devLabel(d):'?')+(pst.player==myKey()?' (this phone)':'');
    el.textContent='Party '+pst.code+' · '+pst.members.length+' listening · playing on '+where;
  }
  $('unblock').hidden=!(blocked&&isPlayer(pst));
}
function renderParty(){
  renderStat();renderShuf();renderUpNext();
  const inP=!!pst&&!pst.solo;
  $('partylbl').textContent=inP?'Party ●':'Party';
  $('party').classList.toggle('on',inP);$('sbparty').classList.toggle('on',inP);$('sbparty').textContent=inP?'Party ●':'Party';
  if(pst)setPlay(pst.playing);
  if($('ddlg').open)renderDevices();
  if(!$('pdlg').open)return;
  $('pout').hidden=inP;$('pin').hidden=!inP;
  if(!inP)return;
  $('pcodeshow').textContent=pst.code;
  $('pwho').textContent='Host: '+pst.host+' · Here: '+pst.members.join(', ');
  $('pend').hidden=pst.host!=me;
  $('pmall').classList.toggle('on',pst.mode=='all');$('pmone').classList.toggle('on',pst.mode!='all');
  $('pdevsbox').hidden=pst.mode=='all';
  $('pmodehint').textContent=pst.mode=='all'?'Every phone in the party plays the song, in sync.':'Only the chosen phone plays. The other phones are remote controls.';
  const box=$('pdevs');box.textContent='';
  const dup=d=>pst.devices.filter(x=>devLabel(x)==devLabel(d)).length>1;
  pst.devices.forEach(d=>{
    const b=btn((d.id==pst.player?'● ':'○ ')+devLabel(d)+(dup(d)?' ·'+d.id.slice(-3):'')+(d.id==myKey()?' (this phone)':''),'pill',()=>switchTo(d.id));
    b.style.cssText='width:100%;margin-bottom:6px;justify-content:flex-start';box.append(b);
  });
  const q=$('pqueue');q.textContent='';
  if(!pst.queue.length)q.textContent='Nothing queued. Use ＋ on a song to add it.';
  pst.queue.forEach(id=>{const r=document.createElement('div');r.textContent='· '+songTitle(id);q.append(r)});
  $('pspkrow').hidden=!au.setSinkId;
}

/* "Play on" device picker (works alone, in a session and in a party) */
function renderDevices(){
  const box=$('ddev');box.textContent='';
  const list=pst?pst.devices:myDevs,player=pst?pst.player:myKey(),all=!!pst&&!pst.solo&&pst.mode=='all';
  const dup=d=>list.filter(x=>devLabel(x)==devLabel(d)).length>1;
  if(pst&&!pst.solo){
    const a=btn((all?'● ':'○ ')+'All devices in the party','pill',()=>{setMode('all');$('ddlg').close()});
    a.style.cssText='width:100%;margin-bottom:6px;justify-content:flex-start';box.append(a);
  }
  list.forEach(d=>{
    const b=btn((d.id==player&&!all?'● ':'○ ')+devLabel(d)+(dup(d)?' ·'+d.id.slice(-3):'')+(d.id==myKey()?' (this device)':''),'pill',()=>chooseDevice(d.id));
    b.style.cssText='width:100%;margin-bottom:6px;justify-content:flex-start';box.append(b);
  });
  if(!list.length)box.textContent='No devices online yet.';
  else if(list.length==1)$('dmsg2').textContent='Sign in to Groovy on another device to play there.';
  $('dstop').hidden=!(pst&&pst.solo);
}
async function chooseDevice(id){
  $('dmsg2').textContent='';
  if(pst){switchTo(id);$('ddlg').close();return}
  if(id==myKey())return;
  if(!cur){$('dmsg2').textContent='Pick a song first, then choose where to play it.';return}
  $('dmsg2').textContent='Switching…';
  try{await startSession(id);$('ddlg').close()}catch(e){$('dmsg2').textContent=e.message}
}
async function startSession(target){
  const wasPlaying=!au.paused,pos=au.currentTime||0;
  if(target!=myKey())au.pause();  // stop here at once; the other device takes over
  const t0=Date.now(),r=await api('api/session/transfer','POST',{dev,name:devName,target,song:cur.id,pos,playing:wasPlaying,low:pickLevel()=='low'});
  myDevs=r.devices;off=r.now*1000-(t0+Date.now())/2;beginState(r.session,'api/session/');
  if(shuffleOn)act({act:'shuffle',on:true,list:pool()});
}
$('devbtn').onclick=()=>{$('dmsg2').textContent='';renderDevices();$('ddlg').showModal()};
$('dclose').onclick=()=>$('ddlg').close();
$('dstop').onclick=async()=>{try{await api('api/session/end','POST',{dev,name:devName})}catch(e){}partyGone('');$('ddlg').close()};

/* party dialog */
$('party').onclick=()=>{dmsg('');$('pdlg').showModal();renderParty()};
$('pclose').onclick=()=>$('pdlg').close();
$('pstart').onclick=async()=>{
  unlock();
  const song=pst?pst.song:cur&&cur.id,playing=pst?pst.playing:!!cur&&!au.paused,pos=pst?(pst.song?wantNow():0):au.currentTime||0;
  try{  // the party starts with the song you are listening to, at the same spot
    const st=await api('api/party/create','POST',{dev,name:devName,song,pos,playing,mode:'all',low:pickLevel()=='low'});
    off=st.now*1000-Date.now();beginState(st,'api/party/');
  }catch(e){dmsg(e.message)}
};
$('pjoin').onclick=async()=>{unlock();try{const st=await api('api/party/join','POST',{dev,name:devName,code:$('pcode').value});off=st.now*1000-Date.now();beginState(st,'api/party/');history.replaceState(null,'',location.pathname)}catch(e){dmsg(e.message)}};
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
