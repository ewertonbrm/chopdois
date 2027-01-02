const $=id=>document.getElementById(id);
const PATCHES=[[0x1fc9f,[0x20,0x0c],[0x18,0x0c]],[0x1fed4,[0x91,0x38,0x08],[0,0,0]],[0x0de5,[0xd6,0x08],[0xd6,0]],
 [0x3799,[0x3d],[0]],[0x3ba8,[0x3d],[0]],[0x3bef,[0x3d],[0]]];
(async()=>{
const [m,rom]=await Promise.all([Binjgb(),fetch('game.gb').then(r=>r.arrayBuffer())]);
const size=(rom.byteLength+0x7fff)&~0x7fff;
let ptr; // o emulator_delete libera este buffer: aloca um novo a cada boot
const heap=(p,n)=>new Uint8Array(m.HEAP8.buffer,p,n);
const AC=new (window.AudioContext||window.webkitAudioContext)();
let inv=true,sound=true,e,joy,next=0;
const patch=()=>PATCHES.forEach(([o,a,b])=>heap(ptr+o,a.length).set(inv?b:a));
const keys=new Map();
function palette(){for(let t=0;t<3;t++)m._emulator_set_bw_palette_simple(e,t,0xff0fbc9b,0xff0fac8b,0xff306230,0xff0f380f)}
function boot(){
 if(e){m._emulator_delete(e);m._joypad_delete(joy)}
 ptr=m._malloc(size);heap(ptr,size).fill(0);heap(ptr,size).set(new Uint8Array(rom));
 e=m._emulator_new_simple(ptr,size,AC.sampleRate,2048,0);
 patch(); // depois da verificação do cabeçalho
 joy=m._joypad_new();m._emulator_set_default_joypad_callback(e,joy);
 palette();
}
boot();
const ctx=$('cv').getContext('2d'),img=ctx.createImageData(160,144);
function audio(){
 if(!sound||AC.state!=='running')return;
 const src=heap(m._get_audio_buffer_ptr(e),m._get_audio_buffer_capacity(e));
 const n=2048,buf=AC.createBuffer(2,n,AC.sampleRate);
 for(let c=0;c<2;c++){const o=buf.getChannelData(c);for(let i=0;i<n;i++)o[i]=src[2*i+c]/255*.4}
 const s=AC.createBufferSource();s.buffer=buf;s.connect(AC.destination);
 const now=AC.currentTime;if(next<now||next>now+.25)next=now+.05;
 s.start(next);next+=n/AC.sampleRate;
}
let last;
function loop(t){
 const dt=Math.min((t-(last??t))/1000,.05);last=t;
 const until=m._emulator_get_ticks_f64(e)+dt*4194304;
 for(;;){
  const ev=m._emulator_run_until_f64(e,until);
  if(ev&1)img.data.set(heap(m._get_frame_buffer_ptr(e),m._get_frame_buffer_size(e)));
  if(ev&2)audio();
  if(ev&4)break;
 }
 ctx.putImageData(img,0,0);requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
// controles
const NAMES=['up','down','left','right','A','B','start','select'];
function sync(){
 const on=new Set([...keys.values()].flat());
 NAMES.forEach(k=>m['_set_joyp_'+k](e,on.has(k)));
 [['u','up'],['d','down'],['l','left'],['r','right']].forEach(([i,k])=>$(i).classList.toggle('on',on.has(k)));
 document.querySelectorAll('[data-k]').forEach(el=>el.classList.toggle('on',on.has(el.dataset.k)));
}
function hit(ev){
 const r=$('dpad').getBoundingClientRect(),x=ev.clientX-r.left-72,y=ev.clientY-r.top-72;
 if(Math.abs(x)<90&&Math.abs(y)<90){const k=[];if(x<-20)k.push('left');if(x>20)k.push('right');if(y<-20)k.push('up');if(y>20)k.push('down');return k}
 const k=document.elementFromPoint(ev.clientX,ev.clientY)?.dataset?.k;return k?[k]:[];
}
addEventListener('pointerdown',ev=>{AC.resume();if(ev.target.closest('button'))return;ev.target.releasePointerCapture?.(ev.pointerId);keys.set(ev.pointerId,hit(ev));sync()});
addEventListener('pointermove',ev=>{if(keys.has(ev.pointerId)){keys.set(ev.pointerId,hit(ev));sync()}});
['pointerup','pointercancel'].forEach(n=>addEventListener(n,ev=>{keys.delete(ev.pointerId);sync()}));
const KB={ArrowUp:'up',ArrowDown:'down',ArrowLeft:'left',ArrowRight:'right',KeyX:'A',KeyZ:'B',Enter:'start',ShiftRight:'select'};
addEventListener('keydown',ev=>{if(KB[ev.code]){ev.preventDefault();AC.resume();keys.set(ev.code,[KB[ev.code]]);sync()}});
addEventListener('keyup',ev=>{keys.delete(ev.code);sync()});
addEventListener('blur',()=>{keys.clear();sync()});
$('inv').onclick=()=>{inv=!inv;patch();$('inv').textContent='Invencível: '+(inv?'sim':'não')};
$('snd').onclick=()=>{sound=!sound;$('snd').textContent='Som: '+(sound?'sim':'não')};
// save state: um slot no IndexedDB
const db=new Promise((ok,no)=>{const q=indexedDB.open('chop2',1);q.onupgradeneeded=()=>q.result.createObjectStore('s');q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error)});
const store=async(mode,fn)=>{const d=await db;return new Promise((ok,no)=>{const t=d.transaction('s',mode),q=fn(t.objectStore('s'));t.oncomplete=()=>ok(q.result);t.onerror=t.onabort=()=>no(t.error)})};
function state(data){
 const f=m._state_file_data_new(e),b=heap(m._get_file_data_ptr(f),m._get_file_data_size(f));
 let out=null;
 if(data){if(data.length===b.length){b.set(data);if(m._emulator_read_state(e,f)===0)out=data}}
 else if(m._emulator_write_state(e,f)===0)out=b.slice();
 m._file_data_delete(f);m._free(f);return out;
}
let slot=null,timer,over=0;
const say=t=>{$('msg').textContent=t;clearTimeout(timer);timer=setTimeout(()=>$('msg').textContent='',3000)};
$('lod').disabled=true;
store('readonly',s=>s.get('slot1')).then(v=>{if(v){slot=v;$('lod').disabled=false}}).catch(()=>say('Não consegui ler o save'));
$('sav').onclick=async()=>{
 if(slot&&!over){$('sav').textContent='Substituir?';over=setTimeout(()=>{over=0;$('sav').textContent='Salvar'},2500);return}
 clearTimeout(over);over=0;$('sav').textContent='Salvar';
 const data=state();if(!data)return say('Falha ao salvar');
 try{await store('readwrite',s=>s.put(data,'slot1'));slot=data;$('lod').disabled=false;say('Jogo salvo');navigator.storage?.persist?.()}
 catch{say('Falha ao salvar')}
};
$('lod').onclick=()=>{if(state(slot)){palette();patch();next=0;say('Jogo carregado')}else say('Save incompatível')};
let armed;$('rst').onclick=()=>{if(armed){boot();armed=0;$('rst').textContent='Reiniciar'}else{armed=1;$('rst').textContent='Toque de novo';setTimeout(()=>{armed=0;$('rst').textContent='Reiniciar'},2500)}};
})();
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js');
