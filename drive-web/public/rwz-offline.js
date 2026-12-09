/* The offline entry point has no dependency on the authenticated Next.js shell. */
(() => {
  const $ = id => document.getElementById(id);
  const scopeKey = 'rwz-offline-owner';
  let owner, dir, prefix, active, objectUrl, workerReady = false;
  const query = new URLSearchParams(location.hash.slice(1));
  const source = query.get('src') || '';
  const valid = /^\/api\/(?:files\/[\w-]+\/stream|cinema\/(?:items\/[\w-]+\/video|downloads\/[\w-]+\/audio))$/.test(source);
  const key = query.get('key') || source;
  const title = query.get('title') || 'Mídia';
  const kind = query.get('kind') === 'audio' ? 'audio' : 'video';
  const status = text => { $('status').textContent = text; };
  function entries() {
    return Object.keys(localStorage).filter(k => k.startsWith(prefix)).map(k => JSON.parse(localStorage[k])).sort((a,b)=>a.title.localeCompare(b.title));
  }
  function stopPlayer() {
    const player = $('media').firstChild;
    if (player) {player.pause();player.removeAttribute('src');player.load();player.remove();}
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = ''; $('play').hidden = true;
  }
  async function play(item) {
    stopPlayer();
    const file = await (await dir.getFileHandle(item.file)).getFile();
    if (file.size !== item.bytes) throw new Error('A cópia local está incompleta. Baixe novamente.');
    const player = document.createElement(item.kind);
    objectUrl = URL.createObjectURL(file.slice(0,file.size,item.mime));
    player.controls = true; player.playsInline = true; player.src = objectUrl;
    const stored=localStorage.getItem('rwz-device-volume');
    const level=stored===null?1:Number(stored);
    player.volume=Number.isFinite(level)&&level>=0&&level<=1?level:1;
    const slider=$('volume');slider.value=player.volume;
    slider.oninput=()=>{player.muted=false;player.volume=Number(slider.value);};
    player.onvolumechange=()=>{slider.value=player.muted?0:player.volume;localStorage.setItem('rwz-device-volume',String(player.volume));};
    const remember = () => {
      if (localStorage.getItem(scopeKey)!==owner || !localStorage.getItem(prefix+item.key)) return;
      if (Number.isFinite(player.duration)) {
        item.position = player.ended ? 0 : player.currentTime;
        localStorage.setItem(prefix+item.key,JSON.stringify(item));
      }
    };
    player.addEventListener('loadedmetadata',()=>{if(item.position>0 && item.position<player.duration)player.currentTime=item.position;});
    let last=0;
    player.ontimeupdate=()=>{if(Math.abs(player.currentTime-last)>4){last=player.currentTime;remember();}};
    player.onpause=remember;player.onended=remember;
    player.onerror=()=>status('O navegador não conseguiu reproduzir este formato.');
    $('now').textContent=item.title;$('media').append(player);$('play').hidden=false;
    await player.play().catch(()=>{});
  }
  const safe = fn => () => Promise.resolve().then(fn).catch(e=>status(e.message));
  const expanded=new Set();
  function render(){
    const list=$('list');list.replaceChildren();
    const saved=entries();
    if(!saved.length)list.textContent='Os filmes e episódios baixados aparecem aqui.';
    const groups=new Map();
    for(const item of saved){
      const row=document.createElement('article'),name=document.createElement('span'),open=document.createElement('button'),remove=document.createElement('button');
      name.textContent=item.title+' · '+Math.ceil(item.bytes/1048576)+' MB';
      open.textContent=item.kind==='audio'?'Ouvir':'Assistir';open.onclick=safe(()=>play(item));
      remove.textContent='Remover';remove.onclick=safe(async()=>{
        if(!confirm('Remover a cópia de “'+item.title+'” deste aparelho?'))return;
        stopPlayer();await dir.removeEntry(item.file).catch(e=>{if(e.name!=='NotFoundError')throw e;});localStorage.removeItem(prefix+item.key);render();
      });
      row.append(name,open,remove);
      const legacy=item.title.match(/^(.+?) · T\d+ (?:· )?E\d+/);
      const group=item.series||legacy?.[1];
      if(!group){list.append(row);continue;}
      if(!groups.has(group)){
        const details=document.createElement('details'),summary=document.createElement('summary');
        summary.textContent=item.seriesName||legacy?.[1]||item.title;
        details.open=expanded.has(group);
        details.ontoggle=()=>{if(!details.isConnected)return;if(details.open)expanded.add(group);else expanded.delete(group);};
        details.append(summary);list.append(details);groups.set(group,details);
      }
      groups.get(group).append(row);
    }
    $('transfer').hidden=!valid || !!localStorage.getItem(prefix+key);
  }
  async function download(){
    if(!workerReady)throw new Error('Aguarde a preparação do modo offline.');
    if(active)return;
    if(localStorage.getItem(scopeKey)!==owner)throw new Error('A conta mudou. Abra Downloads novamente.');
    const controller=new AbortController();active=controller;
    const name=crypto.randomUUID(),bar=document.querySelector('progress');
    let writer;
    $('save').disabled=true;$('cancel').hidden=false;bar.hidden=false;
    try{
      await navigator.storage.persist?.().catch(()=>false);
      const r=await fetch(source,{signal:controller.signal,cache:'no-store'});
      if(r.status!==200 || !r.body)throw new Error('Não foi possível baixar o arquivo completo.');
      const mime=(r.headers.get('content-type')||'').split(';')[0];
      if(!/^(audio\/|video\/|application\/octet-stream$)/.test(mime))throw new Error('A fonte não entregou um arquivo de mídia.');
      const total=Number(r.headers.get('content-length')),space=await navigator.storage.estimate();
      if(total && space.quota && total>space.quota-(space.usage||0))throw new Error('Espaço insuficiente neste aparelho.');
      const handle=await dir.getFileHandle(name,{create:true});writer=await handle.createWritable();
      const reader=r.body.getReader();let bytes=0,paint=0;
      for(;;){
        const {value,done}=await reader.read();if(done)break;
        await writer.write(value);bytes+=value.length;
        if(Date.now()-paint>300){paint=Date.now();if(total){bar.max=total;bar.value=bytes;}status('Baixando · '+Math.ceil(bytes/1048576)+' MB. Mantenha esta tela aberta.');}
      }
      if(!bytes || total && total!==bytes)throw new Error('Transferência incompleta. Tente novamente.');
      if(localStorage.getItem(scopeKey)!==owner)throw new Error('A conta mudou.');
      await writer.close();writer=null;
      const old=localStorage.getItem(prefix+key);
      localStorage.setItem(prefix+key,JSON.stringify({key,title,kind,file:name,mime,bytes,series:query.get('series'),seriesName:query.get('seriesName')}));
      if(old)await dir.removeEntry(JSON.parse(old).file).catch(()=>{});
      status('Pronto para usar sem internet.');render();
    }catch(e){
      controller.abort();await writer?.abort().catch(()=>{});await dir.removeEntry(name).catch(()=>{});
      status(e.name==='AbortError'?'Download cancelado.':e.name==='QuotaExceededError'?'Espaço insuficiente neste aparelho.':e.message);
    }finally{active=null;$('save').disabled=false;$('cancel').hidden=true;bar.hidden=true;}
  }
  window.addEventListener('storage',e=>{if(e.key===scopeKey){active?.abort();stopPlayer();location.reload();}else if(e.key?.startsWith(prefix))render();});
  window.addEventListener('pagehide',()=>{active?.abort();stopPlayer();});
  async function init(){
    if(!navigator.storage?.getDirectory || !('serviceWorker' in navigator))throw new Error('Abra o RWZ por HTTPS em um navegador com armazenamento offline.');
    try{
      const r=await fetch('/api/auth/me',{cache:'no-store',signal:AbortSignal.timeout(3500)});
      if(r.ok){const me=await r.json();if(!me.id)throw new Error();localStorage.setItem(scopeKey,me.id);}
      else if([401,403].includes(r.status))localStorage.removeItem(scopeKey);
    }catch{}
    owner=localStorage.getItem(scopeKey);if(!owner)throw new Error('Entre na sua conta online uma vez para usar o modo offline.');
    dir=await (await navigator.storage.getDirectory()).getDirectoryHandle('rwz-'+owner,{create:true});
    prefix='rwz-copy:'+owner+':';
    if(!await navigator.serviceWorker.getRegistration('/'))await navigator.serviceWorker.register('/rwz-worker.js');
    await navigator.serviceWorker.ready;workerReady=true;
    $('title').textContent=title;$('save').onclick=safe(download);$('cancel').onclick=()=>active?.abort();
    render();
  }
  init().catch(e=>status(e.message));
})();
