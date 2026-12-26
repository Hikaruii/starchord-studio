const pitch=n=>['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'][n%12]+Math.floor(n/12)
function parse(buf){
 let a=new Uint8Array(buf),p=0,tracks=[],tempo=0,max=0
 const num=k=>{let n=0;while(k--){if(p>=a.length)throw Error('文件不完整');n=n*256+a[p++]}return n}
 const vl=()=>{let v=0,x;do{x=num(1);v=v*128+(x&127);if(v>268435455)throw Error('MIDI 时间无效')}while(x>127);return v}
 if(num(4)!=0x4d546864||num(4)!=6||num(2)>1)throw Error('仅支持 MIDI 0 / 1')
 let count=num(2),q=num(2);if(!q||q>32767)throw Error('不支持 SMPTE')
 for(let i=0;i<count;i++){
 if(num(4)!=0x4d54726b)throw Error('轨道数据无效')
 let end=num(4)+p,t=0,st,notes=[],name='',active={}
 while(p<end){t+=vl();if(a[p]>=128)st=num(1)
 if(st===255){let type=num(1),len=vl()
 if(type===81&&len===3){let u=num(3);if(!tempo)tempo=Math.round(6e7/u)}
 else{if(type===3)name=new TextDecoder().decode(a.slice(p,p+len));p+=len}
 }else if(st===240||st===247){let len=vl();p+=len}
 else if(st>=128&&st<240){let kind=st>>4,n=num(1),v=kind==12||kind==13?0:num(1),key=(st%16)*128+n
 if(kind===9&&v)active[key]=[t,n,v]
 else if((kind===8||kind===9)&&active[key]){let [start,k,vel]=active[key];if(t>start)notes.push([start/q,(t-start)/q,k,vel]);delete active[key]}}
 else throw Error('无效 MIDI')
 }
 max=Math.max(t/q,max);if(notes.length)tracks.push({name,notes:notes.sort((x,y)=>x[0]-y[0])})
 }
 if(!tracks.length||max>20000||tracks.reduce((sum,x)=>sum+x.notes.length,0)>30000)throw Error('MIDI 无音符或超出长度')
 return {tracks,tempo,max}
}
function exportMidi(tracks,bpm,shift){
 const be=(v,k)=>Array.from({length:k},(_,i)=>(v>>8*(k-i-1))&255)
 const vl=v=>{let a=[v&127];while(v>>=7)a.unshift((v&127)|128);return a}
 let out=[77,84,104,100,0,0,0,6,0,+(tracks.length>1),...be(tracks.length,2),1,224]
 tracks.forEach(({notes,kind},i)=>{
 let data=[0,255,81,3,...be(Math.round(6e7/bpm),3)],last=0,events=[]
 let ch=i%15;if(ch>=9)ch++;if(kind==='Drums')ch=9
 for(let [b,l,k,v] of notes){k=Math.max(0,Math.min(127,k+shift));events.push([Math.round(b*480),144+ch,k,v],[Math.round((b+l)*480),128+ch,k,0])}
 events.sort((a,b)=>a[0]-b[0]||a[1]-b[1]).forEach(([t,...m])=>{data.push(...vl(t-last),...m);last=t})
 data.push(...vl(Math.ceil(last/1920)*1920-last),255,47,0);out.push(77,84,114,107,...be(data.length,4));for(let x of data)out.push(x)
 })
 return new Uint8Array(out)
}
function voice(ctx,dest,n,t,d,v,kind){
 if(kind==='Drums'){
  const env=ctx.createGain(),clap=n===39,pulse=n===76
  const len=clap?.15:pulse?.075:.28
  env.connect(dest);env.gain.setValueAtTime(v/127*(clap?.3:pulse?.19:.65),t)
  env.gain.exponentialRampToValueAtTime(.0001,t+len)
  if(clap){
   const src=ctx.createBufferSource(),buf=ctx.createBuffer(1,Math.ceil(len*ctx.sampleRate),ctx.sampleRate),a=buf.getChannelData(0)
   for(let i=0;i<a.length;i++)a[i]=(Math.random()*2-1)*(i/ctx.sampleRate<.032&&i/ctx.sampleRate%.011>.005?.15:1)
   const filter=ctx.createBiquadFilter();filter.type='highpass';filter.frequency.value=1100
   src.buffer=buf;src.connect(filter);filter.connect(env);src.start(t)
  }else{
   const o=ctx.createOscillator();o.type=pulse?'triangle':'sine'
   o.frequency.setValueAtTime(pulse?540:155,t);o.frequency.exponentialRampToValueAtTime(pulse?270:64,t+.024)
   if(!pulse)o.frequency.exponentialRampToValueAtTime(43,t+.18)
   o.connect(env);o.start(t);o.stop(t+len)
  }
  return
 }
 let freq=440*2**((n-69)/12),g=ctx.createGain(),osc=ctx.createOscillator(),filter=ctx.createBiquadFilter()
 osc.type=kind==='Pad'?'sawtooth':kind==='Bass'?'triangle':'sine'
 osc.frequency.value=freq
 filter.frequency.value=kind==='Bass'?305:kind==='Pad'?1050:4600
 let a=g.gain,peak=v/127*(kind==='Bass'?.47:kind==='Pad'?.093:.18)
 a.setValueAtTime(0,t);a.linearRampToValueAtTime(peak,t+Math.min(d*.3,kind==='Pad'?.14:.009))
 a.exponentialRampToValueAtTime(peak*(kind==='Keys'?.38:.85),t+d)
 let end=t+d+(kind==='Pad'?.36:kind==='Bass'?.035:.13)
 a.exponentialRampToValueAtTime(.00001,end)
 osc.connect(filter);filter.connect(g);g.connect(dest);osc.start(t);osc.stop(end)
 if(kind==='Keys'){let h=ctx.createOscillator(),amp=ctx.createGain();h.frequency.value=freq*2.003;amp.gain.setValueAtTime(.34,t);amp.gain.exponentialRampToValueAtTime(.001,t+.45);h.connect(amp);amp.connect(g);h.start(t);h.stop(end)}
}

const $=s=>document.querySelector(s),$$=s=>Array.from(document.querySelectorAll(s)),esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;')
const paths={add:'M12 5v14M5 12h14',folder:'M3 6h7l2 2h9v12H3z',cloud:'M6 18a5 5 0 0 1 0-10 7 7 0 0 1 13 2 4 4 0 1 1 0 8M9 14l2 2 5-5',down:'M5 15v5h14v-5M12 3v12m-5-5 5 5 5-5',up:'M4 16v4h16v-4M12 16V3m-5 5 5-5 5 5',play:'M6 4v16l14-8z',pause:'M8 5v14M16 5v14',prev:'M5 5v14M19 5 8 12l11 7z',loop:'M3 12V9q0-4 4-4h13l-3-3M21 12v3q0 4-4 4H4l3 3',wave:'M2 10v4m4-8v12m4-15v18m4-14v10m4-12v14m4-9v4',keys:'M3 5h18v14H3zM8 5v8m4-8v8m4-8v8',note:'M5 5h14v14H5zM8 10h8m-8 4h5',minus:'M5 12h14',close:'M6 6l12 12M6 18 18 6',edit:'M4 20l5-1L21 7l-4-4L5 15zM14 6l4 4',mix:'M4 6h7m4 0h5M4 12h3m4 0h9M4 18h10m4 0h2M11 4v4M7 10v4m7 2v4',lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3',menu:'M3 6h18M3 12h18M3 18h18'}
const icon=k=>'<svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="'+(k==='pause'?4:1.8)+'" stroke-linecap="round" stroke-linejoin="round" fill="'+(k==='play'?'currentColor':'none')+'"><path d="'+paths[k]+'"/></svg>'
const btn=(id,k,title,label='')=>'<button id="'+id+'" title="'+title+'" aria-label="'+title+'">'+icon(k)+label+'</button>'
const colors=['#85e5c0','#b49af9','#78beef','#ffab89','#f5cb7f']
const A=(name,file,offset=0,mute=false)=>({name,file,offset,mute,vol:76})
const M=(name,file,idx=0,kind='Keys')=>({...A(name,file),idx,kind})
let scenes=[],rolls=[],roots=[]
let projects=[{name:'我的项目',key:'E♭ Major',style:'Deep House',scenes:[{name:'主编排',bars:8,bpm:126,tracks:[]}]}],version='',ready=false,p=0,j=0,sel=0,pos=0,loop=true,lo=0,hi=32,bpm=126,shift=0,zoom=1,playing=false,start=0,handles=[],ctx,master,token=0,toastTimer,busy=false
const project=()=>projects[p],scene=()=>project().scenes[j],tracks=()=>scene().tracks,current=()=>tracks()[sel],total=()=>scene().bars*4
const data=new WeakMap(),gain=new WeakMap(),buffers=new Map()
function notes(t){return data.get(t)?.notes||[]}
function init(){if(!ctx)ctx=new AudioContext();if(!master){master=ctx.createDynamicsCompressor();master.connect(ctx.destination)}if(ctx.state==='suspended')ctx.resume()}
function msg(s){$('#msg').textContent=s;$('#msg').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#msg').hidden=true,4300)}
function download(file,name){let el=document.createElement('a');el.href=typeof file==='string'?file:URL.createObjectURL(new Blob([file]));el.download=name;el.click();if(typeof file!=='string')setTimeout(()=>URL.revokeObjectURL(el.href),3000)}

let files={}
let db
function storage(k,val){
 return new Promise((ok,fail)=>{
 if(!db)return fail(Error('请允许本地存储'))
 let tr=db.transaction('lib',val===undefined?'readonly':'readwrite'),store=tr.objectStore('lib')
 let req=val===undefined?store.get(k):store.put(val,k)
 tr.oncomplete=()=>ok(req.result);tr.onabort=()=>fail(Error('保存失败，请检查本地空间'))
 })
}

// Encrypted preview packs. AES-GCM keys stay in the URL fragment and the local
// browser's project library. The public repository holds only random IDs and ciphertext.
const vaults=new Map(),vaultAssets=new Map()
const unhex=s=>Uint8Array.from(s.match(/../g),x=>parseInt(x,16))
function vaultSpec(hash){
 const match=/^#listen=([a-f0-9]{32})\.([1-9]|[12][0-9]|3[0-2])\.([a-f0-9]{64})$/.exec(hash)
 if(!match)throw Error('试听链接不完整')
 return {id:match[1],count:Number(match[2]),key:match[3]}
}
async function vaultPack(hash){
 const cfg=vaultSpec(hash)
 if(vaults.has(hash))return vaults.get(hash)
 const promise=(async()=>{
  const parts=await Promise.all(Array.from({length:cfg.count},async(_,i)=>{
   const path='vault/'+cfg.id+'.'+i+'.txt'
   const r=await fetch(path,{referrerPolicy:'no-referrer',cache:'force-cache'})
   if(!r.ok)throw Error('试听素材尚未发布')
   const body=await r.text()
   if(body.length>800000||!/^[A-Za-z0-9+/=]+$/.test(body))throw Error('试听数据无效')
   return body
  }))
  const ciphertext=Uint8Array.from(atob(parts.join('')),c=>c.charCodeAt(0))
  const key=await crypto.subtle.importKey('raw',unhex(cfg.key),'AES-GCM',false,['decrypt'])
  const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:ciphertext.slice(0,12)},key,ciphertext.slice(12))
  const decoded=await new Response(new Blob([plain]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  if(decoded.byteLength>72*1024*1024)throw Error('试听项目过大')
  const pack=JSON.parse(new TextDecoder().decode(decoded))
  const str=(s,n=80)=>{if(typeof s!=='string'||s.length>n)throw Error('试听数据无效');return s}
  const list=(a,n)=>{if(!Array.isArray(a)||!a.length||a.length>n)throw Error('试听数据无效');return a}
  if(pack.v!==1)throw Error('试听版本不支持')
  const assets=new Map()
  const scenes=list(pack.scenes,20).map((sc,si)=>{
   if(!Number.isFinite(sc.bpm)||sc.bpm<40||sc.bpm>240||!Number.isInteger(sc.bars)||sc.bars<1||sc.bars>256)throw Error('试听数据无效')
   const tracks=list(sc.tracks,24).map((t,ti)=>{
    const name=str(t.name)
    if(t.kind){
     if(!['Keys','Pad','Bass','Drums'].includes(t.kind))throw Error('试听数据无效')
     const pattern=list(t.notes,4096).map(([x,l,n,v])=>{
      if(![x,l,n,v].every(Number.isFinite)||x<0||l<=0||x+l>sc.bars*4||!Number.isInteger(n)||n<0||n>127||!Number.isInteger(v)||v<1||v>127)throw Error('试听数据无效')
      return [x,l,n,v]
     })
     return {...M(name,'score-v1',0,t.kind),pattern,mute:!!t.mute}
    }
    const b64=str(t.audio,48*1024*1024)
    if(!/^[A-Za-z0-9+/=]+$/.test(b64))throw Error('试听音频无效')
    const file='vault:'+cfg.id+':'+si+':'+ti
    const filename=str(t.filename,120)
    if(!/\.(mp3|wav|ogg|m4a|flac)$/i.test(filename))throw Error('试听音频格式不支持')
    assets.set(file,b64)
    return {...A(name,file,0,!!t.mute),filename,vol:Math.min(100,Math.max(0,Number.isFinite(t.vol)?t.vol:100))}
   })
   const report=str(sc.report||'',8000)
   return {name:str(sc.name),bpm:sc.bpm,bars:sc.bars,tracks,report,score:true,vault:true}
  })
  const item={name:str(pack.name),style:str(pack.style),key:str(pack.key),scenes,vault:hash,beatId:hash,memo:scenes.map(s=>s.report).join('\n')}
  for(const [f,b64] of assets)vaultAssets.set(f,b64)
  return item
 })()
 vaults.set(hash,promise)
 try{return await promise}catch(err){vaults.delete(hash);throw err}
}
async function vaultRaw(file){
 if(!vaultAssets.has(file)){
  const pr=projects.find(pr=>pr.vault&&pr.scenes.some(sc=>sc.tracks.some(t=>t.file===file)))
  if(!pr)throw Error('找不到试听项目')
  await vaultPack(pr.vault)
 }
 const b64=vaultAssets.get(file)
 if(!b64)throw Error('试听音频不可用')
 if(!buffers.has(file))buffers.set(file,Uint8Array.from(atob(b64),c=>c.charCodeAt(0)).buffer)
 return buffers.get(file)
}

async function raw(f){
 if(f.startsWith("vault:"))return vaultRaw(f)
 if(f.startsWith('@'))return (await storage(f)).arrayBuffer()
 if(!buffers.has(f))buffers.set(f,Uint8Array.from(atob(files[f]),c=>c.charCodeAt(0)).buffer)
 return buffers.get(f)
}
async function localDownload(t){download(new Uint8Array(await raw(t.file)),t.filename||t.file)}
// Self-contained public MIDI demonstration. No user recordings.
const demoKey='afterglow-01'
function makeDemo(){
 const chordNames=['Fm9','B♭13','E♭maj9','Cm9','Fm9','Gm7','A♭maj9','B♭9sus']
 const chords=[[56,60,63,67],[56,62,65,67],[55,58,62,65],[55,58,62,63],[56,60,63,67],[55,58,62,65],[55,58,60,63],[56,60,63,65]]
 const bass=[29,34,39,36,29,31,32,34],keys=[],low=[],top=[]
 const motif=[[[.75,72],[1.5,75],[2.75,79]],[[.5,77],[1.25,74],[3,70]],[[.75,67],[1.5,70],[2.75,74]],[[.5,75],[2,70]],[[.75,72],[1.5,75],[2.75,79]],[[.5,82],[1.25,79],[3,77]],[[.75,75],[1.5,72],[2.75,70]],[[.5,68],[1.25,70],[3.25,67]]]
 chords.forEach((notes,i)=>{
 const start=i*4,r=bass[i]
 for(const [x,len,v] of (i%2?[[0,.72,80],[1.52,.4,72],[2.52,.87,85]]:[[0,1.1,81],[1.77,.38,66],[2.52,.64,82],[3.52,.28,65]]))
 notes.forEach((n,k)=>keys.push([start+x+k/120,len-k/120,n,v-[2,8,5,0][k]]))
 for(const [x,len,n,v] of [[0,.83,r,100],[1.52,.34,r,84],[2,.42,r+12,61],[2.52,.66,r,94],[3.52,.3,i===7?36:r+7,76]])low.push([start+x,len,n,v])
 motif[i].forEach(([x,n],k)=>top.push([start+x,k===2?.55:.28,n,k===1?72:62]))
 })
 return {demoKey,name:'Afterglow',key:'E♭ Major',style:'Deep House',memo:'原创试听 · 先听和弦与低音，再切换独奏对比高音动机。',scenes:[{name:'夜色 · 8 小节',bars:8,bpm:126,chordNames,tracks:[M('Chords',demoKey),M('Bass',demoKey,1,'Bass'),M('Pluck',demoKey,2)].map((t,i)=>({...t,vol:[70,84,53][i],pattern:[keys,low,top][i]}))}]}
}
async function load(t){
 if(data.has(t))return
 let f=t.file,obj
 if((f===demoKey||f==='beat-v1'||f==='score-v1')&&t.pattern)obj={notes:t.pattern}
 else if(f==='original'||f==='gentle')obj={notes:rolls.flatMap((a,i)=>a.filter(n=>f!=='gentle'||n!==74).map(n=>[i*4,4,n,78])).concat([[3,1,79,75],[19,1,79,75]])}
 else if(f==='sub')obj={notes:roots.flatMap((n,i)=>[[0,.8],[1.5,.35],[2,.78],[3.5,.34]].map(([x,l])=>[i*4+x,l,n,90]))}
 else if(t.kind)obj=parse(await raw(f)).tracks[t.idx]
 else{if(!ctx)ctx=new AudioContext();obj={audio:await ctx.decodeAudioData((await raw(f)).slice(0))}}
 data.set(t,obj)
}
async function save(){
 if(!ready)throw Error('本机存储不可用')
 await storage('library',projects);msg('已保存在本机浏览器')
}
function vol(){
 const solo=tracks().some(t=>t.solo)
 tracks().forEach(t=>{if(gain.has(t))gain.get(t).gain.setTargetAtTime(t.mute||solo&&!t.solo?0:t.vol/100,ctx.currentTime,.008)})
}
function stop(reset=false){
 if(playing)pos=Math.min(hi,Math.max(lo,(ctx.currentTime-start)*bpm/60))
 playing=false
 handles.forEach(n=>{try{n.disconnect()}catch{}});handles=[];if(reset)pos=lo
 $('#play').innerHTML=icon('play');paint()
}
function play(){
 init();if(!tracks().some(t=>data.has(t)))return msg('请等待试听素材加载完成')
 if(pos>=hi-.005||pos<lo)pos=lo
 playing=true;$('#play').innerHTML=icon('pause')
 let sec=60/bpm,now=ctx.currentTime+.045;start=now-pos*sec
 tracks().forEach(t=>{
 let g=ctx.createGain();g.gain.value=0;g.connect(master);handles.push(g);gain.set(t,g)
 let a=data.get(t)?.audio
 if(a){
 let source=ctx.createBufferSource();source.buffer=a;let rate=bpm/scene().bpm
 source.playbackRate.value=rate;source.connect(g)
 let offset=Math.max(0,(pos-t.offset)*sec*rate),when=Math.max(now,start+t.offset*sec)
 if(offset<a.duration&&when<start+hi*sec){source.start(when,offset);source.stop(start+hi*sec)}
 }else for(let [x,l,n,v] of notes(t)){
 x+=t.offset;if(x>=hi||x+l<=pos)continue
 voice(ctx,g,n+shift,Math.max(now,start+x*sec),(Math.min(x+l,hi)-Math.max(pos,x))*sec,v,t.kind)
 }
 });vol()
}
function seek(x){let was=playing;stop();pos=Math.max(lo,Math.min(hi,x));if(was)play();paint()}
function paint(){
 let fraction=pos/total()
 $$('.head').forEach(el=>el.style.left=100*fraction+'%')
 $('#clock').textContent=String(Math.floor(pos/4)+1).padStart(2,'0')+'.'+(Math.floor(pos%4)+1)+'.'+Math.floor(pos%1*4+1)
 let t=pos*60/bpm;$('#elapsed').textContent=Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0')
 if(playing){let box=$('#scroll'),x=60+($('#grid').offsetWidth-60)*fraction;if(x-box.scrollLeft>box.clientWidth-20||x<box.scrollLeft+55)box.scrollLeft=x-80}
}
function tick(){if(playing){pos=Math.max(lo,(ctx.currentTime-start)*bpm/60);if(pos>=hi){stop(true);if(loop)play()}paint()}requestAnimationFrame(tick)}
function cover(i){
 const id='art'+i;let a='<svg viewBox="0 0 100 100" class="art"><defs><linearGradient id="'+id+'" x2=".2" y2="1"><stop stop-color="#30215c"/><stop offset=".48" stop-color="#b096ef"/><stop offset=".72" stop-color="#ffc7a2"/><stop offset="1" stop-color="#775ebc"/></linearGradient></defs><rect width="100" height="100" fill="url(#'+id+')"/><circle cx="62" cy="41" r="18" fill="#ffe2c3"/>'
 for(let j=0;j<6;j++){let d='M0,100';for(let x=0;x<=100;x++)d+='L'+x+','+(53+j*7+6*Math.sin(x/16+j*2)+3*Math.cos(x/6+j)+Math.sin(x*43+j)*1.3);a+='<path d="'+d+' L100 100Z" fill="hsl('+(257-j*3)+' 36% '+(56-8*j)+'%)"/>'}
 return a+'</svg>'
}
$('#studio').innerHTML=`<aside><div class="logo"><svg width="32" height="32" viewBox="0 0 32 32"><path fill="#b59afa" d="M16 0l3.4 10.5L29 3l-6.7 10L32 16l-10 3 7 10-10-7-3 10-3-10-10 7 7-10-10-3 10-3L3 3l10 7z"/></svg>starchord</div><div class="section">我的项目 ${btn('addProject','add','新建项目')}</div><div id="projects"></div><div class="section">项目编排 ${btn('addScene','add','新建编排')}</div><div id="scenes"></div><button id="importOld">导入旧版工作台</button><input type="file" hidden id="oldfile" accept=".html"><div class="spacer"></div><button id="notes">${icon('note')}制作笔记</button><div class="private">${icon('lock')}素材保存在此浏览器</div></aside>
<main><header>${btn('menu','menu','项目列表')}<div id="title"></div><div class="gap"></div><span id="sync">连接中</span>${btn('upload','up','导入音频或 MIDI','导入素材')}</header>
<div class="content"><div class="transport"><div class="group">${btn('prev','prev','回到起点')}${btn('play','play','播放或暂停')}${btn('loop','loop','循环播放')}</div><div class="counter"><b id="clock">01.1.1</b><small id="elapsed">0:00</small></div><div class="tempo"><input aria-label="速度" id="bpm" step="0.1" type="number" min="40" max="240" title="变速会同时改变音频音高"> BPM</div><label>循环 <select id="from"></select> – <select id="to"></select></label><div class="gap"></div><div class="group" id="ab"><button id="a">A 原版</button><button id="b">B 优化</button><button id="c">C 微调</button></div></div>
<section id="report" style="padding:16px;margin-bottom:14px" hidden></section><section><div class="panel" id="panel"></div><div id="scroll"><div id="grid"></div></div><div id="info"></div></section>
<div class="panel mixer"><strong>${icon('mix')} 分轨混音</strong><span id="count"></span><div class="gap"></div>${btn('save','cloud','保存混音和轨道设置','保存混音')}</div><section id="mix"></section>
<div class="bottom">空格键 播放 / 暂停　 ·　 点击时间尺定位　 ·　 拖入 MIDI 或音频添加分轨</div></div></main>
<dialog id="modal"></dialog><div id="msg" hidden></div><input type="file" id="file" hidden multiple accept=".mid,.midi,.wav,.mp3,.flac,.m4a,.ogg">`

function nav(){
 $('#projects').innerHTML=projects.map((x,i)=>'<button class="proj '+(i===p?'on':'')+'">'+cover('p'+i)+'<span>'+esc(x.name)+'<small>'+esc(x.style)+'</small></span></button>').join('')
 $$('.proj').forEach((el,i)=>{el.querySelector('svg').style.filter='hue-rotate('+i*72+'deg)';el.onclick=()=>open(i,0)})
 $('#scenes').innerHTML=project().scenes.map((x,i)=>'<button class="scene '+(i===j?'on':'')+'">'+icon(i===2?'wave':'keys')+esc(x.name)+'</button>').join('')
 $$('.scene').forEach((el,i)=>el.onclick=()=>open(p,i))
 $('#title').innerHTML='<h1>'+esc(project().name)+'</h1><span>'+esc(project().style)+'</span><i></i><span>'+esc(project().key)+'</span>'+btn('edit','edit','编辑项目')
 $('#edit').onclick=()=>form('edit')
}
const opts=(n,v)=>Array.from({length:n},(_,i)=>'<option '+(i===v?'selected':'')+'>'+(i+1)+'</option>').join('')
async function open(a,b,k=0){
 stop();document.body.classList.remove('menu');p=a;j=b;sel=k;let id=++token;try{localStorage.setItem('starchord:current',JSON.stringify([a,b]))}catch{}
 pos=lo=shift=0;zoom=1;hi=total();bpm=scene().bpm;$('#bpm').value=bpm
 $('#from').innerHTML=opts(scene().bars,0);$('#to').innerHTML=opts(scene().bars,scene().bars-1)
 nav();draw();await Promise.all(tracks().map(async t=>{try{await load(t)}catch{msg(t.name+' 载入失败')}if(id===token)draw()}))
}
function wave(t,big=false){
 let a=data.get(t)?.audio,ns=notes(t),w=big?1600:850,path='',scale=scene().bpm/60/total(),offset=t.offset/total()
 if(a){let y=a.getChannelData(0),len=a.duration*scale
 for(let x=0;x<w;x++){let m=0,idx=Math.floor((x/w-offset)*y.length/len),step=Math.ceil(y.length/w/len)
 if(idx<0||idx>=y.length)continue
 for(let i=idx;i<Math.min(idx+step,y.length);i+=Math.max(1,Math.floor(step/70)))m=Math.max(m,Math.abs(y[i]))
 let h=Math.min(47,53*Math.pow(m,.63));path+='M'+x+' '+(50-h)+'v'+2*h}
 }else if(ns.length){let keys=ns.map(x=>x[2]),min=Math.min(...keys),max=Math.max(...keys)
 for(let [x,l,n] of ns)path+='M'+(x/total()+offset)*w+' '+(85-(n-min)*70/Math.max(1,max-min))+'h'+Math.max(1,l/total()*w-1)}
 return '<svg viewBox="0 0 '+w+' 100" preserveAspectRatio="none"><path d="'+path+'" stroke="currentColor" stroke-width="'+(a?0.76:6)+'" fill="none"/></svg>'
}
function grid(){
 let t=current(),ns=notes(t),g=$('#grid'),bars=scene().bars
 if(!t){g.style.width='100%';g.innerHTML='<div class="welcome"><div class="motif">'+Array.from({length:49},(_,i)=>'<i style="height:'+Math.round(7+65*Math.abs(Math.sin(i*.48)*Math.sin(i*.131)))+'px"></i>').join('')+'</div><h2>开始你的编排</h2><p>拖入 MIDI 查看钢琴卷帘，或添加音频分轨同步试听。</p><div class="start"><button id="empty" class="primary">导入 MIDI 或音频</button><button id="restore">导入旧版工作台</button></div><p>素材仅保存在当前浏览器，请保留原文件。</p></div>';$('#restore').onclick=()=>$('#oldfile').click();$('#empty').onclick=()=>$('#file').click();$('#info').innerHTML='';return}
 let keys=ns.map(x=>x[2]+shift),max=ns.length?Math.max(...keys)+1:0,min=ns.length?Math.min(...keys)-1:0
 let rows=max-min+1,ht=Math.max(13,Math.min(26,Math.round(304/rows))),height=t.kind?ht*rows:265
 let left='',cells='',ruler='',tags=''
 for(let n=max;n>=min&&t.kind;n--){
 let black=pitch(n).includes('#')
 left+='<button data-k="'+n+'" class="'+(black?'black':'')+'" style="height:'+ht+'px">'+pitch(n)+'</button>'
 cells+='<div class="line '+(black?'dark':'')+'" style="height:'+ht+'px"></div>'}
 let chordNames=scene().chordNames|| (scene().ab?(tracks()[0].file==='gentle'?['A♭','B♭sus4','Cm','E♭/G','A♭','B♭sus4','Cm','E♭']:tracks()[0].file==='original'?['A♭','B♭add4','Cm','E♭/G','A♭','B♭add4','Cm','E♭']:['A♭maj7','B♭sus4(9)','Cm7','E♭add9/G','A♭maj7','B♭sus4(9)','Cm7','E♭add9']):scene().full?('Cm9 E♭maj9/B♭ Fm9 A♭maj9 Cm9 E♭maj9/B♭ Fm9 B♭7sus4 A♭maj9 Cm9 E♭maj9/G B♭7sus4 A♭maj9 E♭maj9/G Fm11 B♭7sus4 Cm9 A♭maj9 E♭maj9/G B♭7sus4').split(' '):[])
 for(let i=0;i<bars;i++)ruler+='<button data-x="'+i+'" class="'+(i*4>=lo&&i*4<hi?'range':'')+'">'+(i+1)+' <em>'+(!shift&&t.kind?chordNames[i]||'':'')+'</em></button>'
 for(let [x,l,n,v] of ns){let name=pitch(n+shift);tags+='<button data-k="'+(n+shift)+'" title="'+name+' · 力度 '+v+'" class="tile" style="top:'+((max-n-shift)*ht+1)+'px;height:'+(ht-2)+'px;left:'+100*(x+t.offset)/total()+'%;width:calc('+100*l/total()+'% - 1px)">'+(l*zoom>.59?name:'')+'</button>'}
 g.style.width='max(100%, '+(56+Math.min(35000,bars*95*zoom))+'px)'
 g.style.setProperty('--tone',colors[sel%5])
 g.innerHTML='<div class="keyboard"><div>BAR</div>'+left+'</div><div class="timeline" style="--bar:'+100/bars+'%"><div class="ruler">'+ruler+'</div><div class="sheet" style="height:'+height+'px">'+cells+'<div class="stripes"></div>'+tags+(t.kind?'':wave(t,true))+'</div><div class="head"></div></div>'
 $('#info').innerHTML='<span>'+esc(t.name)+'</span><span>'+(t.kind?ns.length+' 个音符　·　FL 音名':(data.get(t)?.audio?.duration.toFixed(2)||'…')+' 秒')+'</span><div class="gap"></div>'+bars+' 小节　·　4/4'
 $$('[data-k]').forEach(el=>el.onclick=()=>{init();voice(ctx,master,+el.dataset.k,ctx.currentTime,.45,86,t.kind);el.classList.add('flash');setTimeout(()=>el.classList.remove('flash'),320);$('#info span').textContent=pitch(+el.dataset.k)+' · '+(440*2**((+el.dataset.k-69)/12)).toFixed(1)+' Hz'})
 $('.timeline').onclick=e=>{if(e.target.closest('[data-k]'))return;let r=$('.timeline').getBoundingClientRect();seek(total()*(e.clientX-r.left)/r.width)}
 paint()
}
function draw(){
 report()
 let t=current()
 $('#ab').hidden=!scene().ab;$('#a').classList.toggle('on',tracks()[0]?.file==='original');$('#b').classList.toggle('on',tracks()[0]?.file==='InTime_Chorus_Keys_126.mid');$('#c').classList.toggle('on',tracks()[0]?.file==='gentle')
 $('#loop').classList.toggle('selected',loop)
 $('#panel').innerHTML='<strong>'+icon(t?.kind?'keys':'wave')+(t?.kind?'钢琴卷帘':'波形')+'</strong>'+(t?.kind?'<select id="kind" aria-label="音色">'+['Keys','Pad','Bass','Drums'].map((x,i)=>'<option value="'+x+'" '+(t.kind===x?'selected':'')+'>'+['电钢琴','柔和 Pad','低音','鼓组'][i]+'</option>').join('')+'</select><label>MIDI 移调 <input id="shift" type="number" min="-24" max="24" value="'+shift+'"></label>':'')+'<div class="gap"></div>'+btn('out','minus','缩小')+'<small>'+Math.round(zoom*100)+'%</small>'+btn('in','add','放大')+(t?.kind?btn('exportMidi','down','导出所有 MIDI 分轨','MIDI'):'')
 if(t?.kind){
 $('#kind').onchange=e=>{t.kind=e.target.value;seek(pos)}
 $('#shift').onchange=e=>{shift=Math.max(-24,Math.min(24,Math.round(+e.target.value)));e.target.value=shift;seek(pos);grid()}
 $('#exportMidi').onclick=()=>{let list=tracks().filter(t=>notes(t).length).map(t=>({kind:t.kind,notes:notes(t).map(([x,...rest])=>[x+t.offset,...rest])}));if(list.length)download(exportMidi(list,bpm,shift),project().name+'_'+bpm+'.mid')}
 }
 $('#in').onclick=()=>{zoom=Math.min(4,zoom*1.25);draw()};$('#out').onclick=()=>{zoom=Math.max(.5,zoom/1.25);draw()}
 grid()
 $('#count').textContent=tracks().length+' 轨'
 $('#mix').innerHTML=tracks().map((tr,i)=>'<div class="track '+(sel===i?'focus':'')+'" style="--tone:'+colors[i%5]+'"><button class="trackname">'+icon(tr.kind?'keys':'wave')+'<span>'+esc(tr.name)+'</span></button><button class="mute '+(tr.mute?'on':'')+'" title="静音">M</button><button class="solo '+(tr.solo?'on':'')+'" title="独奏">S</button><input class="volume" aria-label="音量" type="range" value="'+tr.vol+'"><div class="mini">'+wave(tr)+'<div class="head"></div></div><button class="dl" title="下载分轨">'+icon('down')+'</button><button class="settings" title="分轨设置">'+icon('edit')+'</button></div>').join('')
 $$('.track').forEach((el,i)=>{
 let tr=tracks()[i],q=s=>el.querySelector(s)
 q('.trackname').onclick=()=>{sel=i;draw()}
 q('.mini').onclick=e=>{let r=q('.mini').getBoundingClientRect();sel=i;seek((e.clientX-r.left)/r.width*total());draw()}
 for(let key of ['mute','solo'])q('.'+key).onclick=()=>{tr[key]=!tr[key];vol();draw()}
 q('input').oninput=e=>{tr.vol=+e.target.value;vol()}
 q('.dl').onclick=()=>{if(tr.kind&&notes(tr).length)download(exportMidi([{notes:notes(tr),kind:tr.kind}],bpm,shift),tr.name+'.mid');else if(!tr.kind)localDownload(tr).catch(()=>msg('试听文件尚未载入'))}
 q('.settings').onclick=()=>form('track',i)
 });paint()
}

function form(type,i){
 const modal=$('#modal'),t=tracks()[i],isP=type==='project',edit=type==='edit',track=type==='track'
 const field=(label,key,value,attrs='')=>'<label>'+label+'<input name="'+key+'" required maxlength="60" value="'+esc(value)+'" '+attrs+'></label>'
 modal.innerHTML='<form><h2>'+({project:'新建项目',edit:'项目设置',scene:'新建编排',notes:'制作笔记',track:'分轨设置'})[type]+'</h2>'+
 (type==='notes'?'<textarea name="memo" placeholder="记下下一版想尝试的改动…" maxlength="12000">'+esc(project().memo||'')+'</textarea>':field('名称','title',edit?project().name:track?t.name:'')+
 (isP||edit?field('风格','style',project().style)+field('调性','key',project().key):'')+
 (isP||type==='scene'?field('BPM','tempo',bpm,'type="number" min="40" max="240"'):'')+
 (track?field('起始偏移（拍）','offset',t.offset,'type="number" min="0" max="1024" step=".25"'):'')+
 (type==='scene'?'<label><input type="checkbox" name="copy" checked> 复制当前分轨作为新版本</label>':''))
 +'<footer><button type="button">取消</button><button class="primary">保存</button></footer></form>'
 modal.querySelector('button').onclick=()=>modal.close()
 modal.querySelector('form').onsubmit=async e=>{
 e.preventDefault();if(busy)return
 let f=Object.fromEntries(new FormData(e.target)),snapshot=structuredClone(projects),a=p,b=j
 if(type==='notes')project().memo=f.memo
 if(edit)Object.assign(project(),{name:f.title,key:f.key,style:f.style})
 if(track){scene().bars=Math.max(scene().bars,Math.ceil((+f.offset+duration(t))/4));t.name=f.title;t.offset=+f.offset}
 if(isP||type==='scene'){
 const s=f.copy?structuredClone(scene()):{tracks:[],bars:8}
 s.name=isP?'主编排':f.title;s.bpm=+f.tempo
 if(isP){a=projects.push({name:f.title,key:f.key,style:f.style,scenes:[s]})-1;b=0}
 else b=project().scenes.push(s)-1
 }
 busy=true;try{await save();modal.close();await open(a,b,track?i:0)}catch(err){projects=snapshot;modal.close();msg(err.message);open(p,j)}finally{busy=false}
 }
 modal.showModal()
}
function duration(t){return t.kind?Math.max(0,...notes(t).map(x=>x[0]+x[1])):(data.get(t)?.audio.duration||0)*scene().bpm/60}
async function upload(files){
 if(busy||!ready)return msg('请等待本地存储就绪')
 init();busy=true;let dst=scene(),old=structuredClone(dst),index=dst.tracks.length
 $('#upload').disabled=true
 try{
 for(let file of files){
 if(file.size>48*1024*1024||!file.size)throw Error('单个文件请控制在 48 MB 以内')
 if(!/\.(mid|midi|mp3|wav|m4a|flac|ogg)$/i.test(file.name))throw Error('请导入 MIDI、WAV、MP3、M4A、OGG 或 FLAC')
 msg('正在导入 '+file.name)
 let arr=await file.arrayBuffer(),mid=/\.midi?$/i.test(file.name),m=mid?parse(arr):null
 let audio=mid?null:await ctx.decodeAudioData(arr)
 if(audio&&audio.duration>900)throw Error('音频最长 15 分钟')
 let url='@'+crypto.randomUUID()
 await storage(url,file)
 if(!dst.tracks.length&&m?.tempo)dst.bpm=Math.max(40,Math.min(240,m.tempo))
 let d=mid?m.max:audio.duration*dst.bpm/60
 dst.bars=Math.max(dst.tracks.length?dst.bars:1,Math.ceil(d/4-.0001))
 if(mid)m.tracks.forEach((tr,i)=>{let t=M(tr.name||file.name,url,i,/bass/i.test(tr.name)?'Bass':'Keys');data.set(t,tr);dst.tracks.push(t)})
 else{let t=A(file.name,url);t.filename=file.name;data.set(t,{audio});dst.tracks.push(t)}
 }
 await save();if(scene()===dst)await open(p,j,index)
 }catch(e){Object.assign(dst,old);msg(e.message);if(scene()===dst)open(p,j)}
 finally{busy=false;$('#upload').disabled=false;$('#file').value=''}
}
for(let k of ['a','b','c'])$('#'+k).onclick=async()=>{
 let t=tracks()[0],f={a:'original',b:'InTime_Chorus_Keys_126.mid',c:'gentle'}[k]
 if(!scene().ab)return
 let alt={...t,file:f}
 try{await load(alt);if(t!==tracks()[0])return;data.set(t,data.get(alt));t.file=f;sel=0;seek(pos);draw()}catch{msg('版本载入失败')}
}
$('#addProject').onclick=()=>form('project');$('#addScene').onclick=()=>form('scene');$('#notes').onclick=()=>form('notes')
$('#play').onclick=()=>playing?stop():play();$('#prev').onclick=()=>seek(lo)
$('#loop').onclick=()=>{loop=!loop;draw()}
$('#bpm').onchange=e=>{let was=playing;stop();bpm=Math.min(240,Math.max(40,Math.round(+e.target.value)));e.target.value=bpm;if(was)play();msg('试听变速会改变音频音高，MIDI 保持原调')}
$('#from').onchange=$('#to').onchange=e=>{
 lo=(+$('#from').value-1)*4;hi=+$('#to').value*4
 if(hi<=lo){if(e.target.id==='to')lo=hi-4;else hi=lo+4}
 $('#from').value=lo/4+1;$('#to').value=hi/4;seek(lo);grid()
}
$('#menu').onclick=()=>document.body.classList.toggle('menu')
$('main').addEventListener('click',e=>{if(!e.target.closest('#menu'))document.body.classList.remove('menu')})
$('#save').onclick=async()=>{if(busy)return;busy=true;try{await save()}catch(e){msg(e.message)}finally{busy=false}}
$('#upload').onclick=()=>$('#file').click();$('#file').onchange=e=>upload([...e.target.files])
document.ondragover=e=>e.preventDefault();document.ondrop=e=>{e.preventDefault();if(e.dataTransfer.files.length)upload([...e.dataTransfer.files])}
document.onkeydown=e=>{if(e.code==='Space'&&!$('#modal').open&&!['INPUT','SELECT','TEXTAREA'].includes(e.target.tagName)){e.preventDefault();if(!e.repeat)$('#play').click()}}

function usePack(pack){files=pack.files;rolls=pack.rolls;roots=pack.roots}
$('#importOld').onclick=()=>$('#oldfile').click()
$('#oldfile').onchange=async e=>{
 const f=e.target.files[0];e.target.value=''
 if(!f||!ready)return
 try{
 let buf=await f.arrayBuffer()
 let digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buf)),v=>v.toString(16).padStart(2,'0')).join('')
 if(digest!=='76b61d1376bf4a581f02c6043a4aab33953de67d9ef5ebabf673b79c194e4287')throw Error('请选择原始 Starchord_Offline.html 文件')
 const txt=new TextDecoder().decode(buf),chunk=(a,b)=>txt.split(a)[1].split(b)[0]
 const read=k=>JSON.parse(chunk('const '+k+'=',String.fromCharCode(10)))
 const pack={files:JSON.parse(chunk('<script id="assets" type="application/json">','<'+ '/script>')),roots:read('roots'),rolls:read('rolls')}
 let src=chunk('const scenes=[','let projects=')
 let names=Array.from(src.matchAll(/'([^']+\.(?:mid|mp3|wav|flac))'/g),x=>x[1])
 const [v,m,,br,vo,dem,back,fx,clean,cd,ab]=names
 if(!ab||!names.every(n=>pack.files[n]))throw Error('缺少素材')
 let keys=Object.keys(pack.files).find(x=>x.includes('Chorus_Keys'))
 pack.files['InTime_Chorus_Keys_126.mid']=pack.files[keys]
 scenes=[{name:'副歌和弦',bpm:126,bars:8,ab:true,tracks:[M('Chords','original'),A('Vocal',v),M('Bass','sub',0,'Bass')]},
 {name:'完整编排',full:true,bpm:126,bars:20,tracks:[M('Keys',m),M('Bass',m,1,'Bass'),A('Bridge',br),A('Chorus',vo,32),A('Demo',dem,0,true),A('Backing',back,0,true)]},
 {name:'Vocal Chop',bpm:128,bars:8,tracks:[A('FX',fx),A('Clean',clean,0,true),A('Demo',cd,0,true)]},
 {name:'AB',bpm:126,bars:22,tracks:[A('AB',ab)]}]
 await storage('pack',pack);usePack(pack)
 let idx=projects.findIndex(pr=>pr.seed)
 if(idx<0)idx=projects.push({name:'In Time',key:'E♭ Major',style:'Deep House',scenes,seed:true})-1
 await save();await open(idx,0);document.body.classList.remove('menu')
 }catch(err){msg(err.message)}
}
// #beat: title, bpm, loop start, kick/body and tail range, intro start,
// pulse band, then dot-separated bars for kick, clap, pulse and impact.
// Steps 1..G are sixteenths. Lowercase letters mark softer hits.
// #analysis= base64url UTF-8 JSON [title, style, key, [[name,bpm,bars,report,[[label,kind,notes]]]]]
function analysisLink(hash){
 if(hash.length>64000)throw Error()
 const raw=atob(hash.slice(10).replaceAll('-','+').replaceAll('_','/'))
 const [name,style,key,parts]=JSON.parse(new TextDecoder().decode(Uint8Array.from(raw,c=>c.charCodeAt(0))))
 const str=(s,n=80)=>{if(typeof s!=='string'||s.length>n)throw Error();return s}
 const list=(a,n)=>{if(!Array.isArray(a)||!a.length||a.length>n)throw Error();return a}
 const scenes=list(parts,16).map(([title,bpm,bars,report,lanes])=>{
  if(!Number.isFinite(bpm)||bpm<40||bpm>240||!Number.isInteger(bars)||bars<1||bars>256)throw Error()
  const tracks=list(lanes,24).map(([label,kind,notes])=>{
   if(!['Keys','Pad','Bass','Drums'].includes(kind))throw Error()
   const pattern=list(notes,2048).map(([x,l,n,v])=>{
    if(![x,l,n,v].every(Number.isFinite)||x<0||l<=0||x+l>bars*4||!Number.isInteger(n)||n<0||n>127||!Number.isInteger(v)||v<1||v>127)throw Error()
    return [x,l,n,v]
   })
   return {...M(str(label),'score-v1',0,kind),pattern}
  })
  return {name:str(title),bpm,bars,report:str(report,3000),tracks,score:true}
 })
 return {name:str(name),style:str(style),key:str(key),scenes,beatId:hash,memo:scenes.map(s=>s.report).join('\n')}
}
function beatLink(hash){
 if(hash.length>4096)throw Error()
 const parts=hash.slice(6).split('~')
 if(parts.length!==14||parts[13]!=='v1')throw Error()
 const name=decodeURIComponent(parts[0]).replaceAll('_',' ').trim()
 const [tempo,start,peak,low,high,intro,min,max]=parts.slice(1,9).map(Number)
 if(!name||name.length>80||parts.slice(1,9).some(x=>!/^\d{1,5}(\.\d{1,3})?$/.test(x))||tempo<40||tempo>240)throw Error()
 function section(title,time,detail,i,lanes){
  const bars=parts[i].split('.').length
  const tracks=lanes.map(([label,note,velocity],k)=>{
   const rows=parts[i+k].split('.'), pattern=[]
   if(rows.length!==bars||bars>32)throw Error()
   rows.forEach((row,b)=>{
    if(!/^[1-9a-g]*$/i.test(row)||new Set(row.toUpperCase()).size!==row.length)throw Error()
    for(const c of row){
     const step=parseInt(c,17)-1
     const v=note===76?(step%4?55:90):/[a-g]/.test(c)?65:velocity
     pattern.push([4*b+step/4,.175,note,v])
    }
   })
   return {...M(label,'beat-v1',0,'Drums'),pattern}
  }).filter(t=>t.pattern.length)
  if(!tracks.length)throw Error()
  return {name:title,bpm:tempo,bars,tracks,report:'原曲 '+time.toFixed(2)+' 秒起 · '+detail}
 }
 const scenes=[section('鼓组循环',start,'Kick 主体约 '+peak+' Hz，尾音约 '+low+'–'+high+' Hz。浅色格为弱击。',9,[['Kick',36,112],['Clap',39,100]]),
 section('前奏参考',intro,'节奏声约 '+min+'–'+max+' Hz。Pulse 标记听感节奏，Impact 标记低频重击。',11,[['Pulse',76,90],['Impact',36,110]])]
 return {name,style:'节奏分析',key:'4/4',scenes,beatId:hash,memo:scenes.map(s=>s.name+' · '+s.report).join('\n')}
}
function report(){
 const box=$('#report'),s=scene()
 box.hidden=!s.report&&!s.vault
 if(!s.report&&!s.vault){box.replaceChildren();return}
 let html='<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><strong>音乐分析</strong>'
 project().scenes.forEach((part,i)=>{if(part.report)html+='<button data-part="'+i+'" class="'+(j===i?'primary':'')+'">'+esc(part.name)+'</button>'})
 html+='</div><p style="white-space:pre-line;overflow-wrap:anywhere;line-height:1.7;margin:10px 0">'+esc(s.report)+' 每拍 '+(60000/s.bpm).toFixed(1)+' ms · 每格 '+(15000/s.bpm).toFixed(1)+' ms</p>'
 if(s.vault)html+='<p style="margin:0 0 8px;font-size:12px;color:#9ddcc3">加密在线试听 · '+(s.tracks.some(t=>!t.kind)?'选择播放即可听到处理后音频 · 点击分轨查看波形':'本页为 MIDI 载波参考')+'</p>'
 if(!s.score){
 html+='<div style="max-height:290px;overflow:auto"><div style="min-width:448px;display:grid;grid-template-columns:78px repeat(16,1fr);gap:4px;text-align:center;line-height:23px;font-size:12px"><span>1/16</span>'
 for(let i=1;i<=16;i++)html+='<span>'+i+'</span>'
 for(let b=0;b<s.bars;b++)s.tracks.forEach((t,i)=>{
  if(t.file!=='beat-v1')return
  html+='<span style="text-align:left">'+(b+1)+' · '+esc(t.name)+'</span>'
  for(let k=0;k<16;k++){
   const x=b*4+k/4,v=t.pattern.find(a=>a[0]+t.offset===x)?.[3]
   html+='<button data-beat="'+x+'" title="第 '+(b+1)+' 小节 · 第 '+(k+1)+' 格 · 力度 '+(v||0)+'" style="padding:0;min-width:0;height:22px;border:0;border-radius:4px;background:'+(v?colors[i%5]:k%8<4?'#283040':'#343d50')+';opacity:'+(v&&v<80?.48:1)+'"></button>'
  }
 })
 html+='</div></div><small style="display:block;margin-top:10px">点击格子定位 · 力度为估算，试听使用合成鼓声 · 保存混音可留在本机</small>'
 }
 box.innerHTML=html
 box.querySelectorAll('[data-part]').forEach(el=>el.onclick=()=>open(p,+el.dataset.part))
 box.querySelectorAll('[data-beat]').forEach(el=>el.onclick=()=>seek(+el.dataset.beat))
}
async function boot(){
 tick()
 try{
 db=await new Promise((ok,fail)=>{let req=indexedDB.open('Starchord_Pages_v1',1);req.onupgradeneeded=()=>req.result.createObjectStore('lib');req.onsuccess=()=>ok(req.result);req.onerror=fail})
 const pack=await storage('pack');if(pack)usePack(pack);let saved=await storage('library');if(saved?.length)projects=saved
 ready=true;$('#sync').textContent='仅存本机'
 }catch{$('#sync').textContent='仅试听';msg('浏览器未启用本地存储，无法保存')}
 let idx=[];try{idx=JSON.parse(localStorage.getItem('starchord:current')||'[]')}catch{}
 let demo=projects.findIndex(x=>x.demoKey===demoKey)
 if(demo<0)demo=projects.push(makeDemo())-1
 if(new URLSearchParams(location.search).get('project')==='afterglow'||!projects.some(x=>!x.demoKey&&x.scenes.some(s=>s.tracks.length)))idx=[demo,0]
 if(location.hash.startsWith('#listen=')){
  try{
   let k=projects.findIndex(pr=>pr.vault===location.hash)
   if(k<0){
    $('#sync').textContent='正在解密试听…'
    const item=await vaultPack(location.hash)
    k=projects.push(item)-1
    if(ready)try{await storage('library',projects)}catch{}
   }
   $('#sync').textContent='加密试听 · 仅存本机'
   idx=[k,0]
  }catch{msg('试听链接无法解密或素材还未发布，请刷新或检查链接');$('#sync').textContent='仅存本机'}
 }else if(/^#(beat|analysis)=/.test(location.hash)){
  try{
   const item=location.hash.startsWith('#beat=')?beatLink(location.hash):analysisLink(location.hash)
   let k=projects.findIndex(pr=>pr.beatId===item.beatId)
   if(k<0)k=projects.push(item)-1
   idx=[k,0]
  }catch{msg('分析链接不完整，请重新复制')}
 }
 if(projects[idx[0]]?.scenes[idx[1]])await open(idx[0],idx[1]);else await open(0,0)
}
window.addEventListener('hashchange',()=>{if(/^#(beat|analysis|listen)=/.test(location.hash))location.reload()})
boot()
