(() => {
  'use strict';
  if(globalThis.__memoCatCapture)return;globalThis.__memoCatCapture=true;
  const ZH_FALLBACK={
    'content.sidebarTitle':'MemoCat 对话资料库',
    'content.extUpdatedRefresh':'扩展已更新，请刷新页面',
    'content.extUnavailable':'扩展暂不可用，请刷新页面',
    'content.logoTitle':'打开 MemoCat 侧边栏（按住可拖拽）',
    'content.actionTitle':'点击立即保存当前页面对话',
    'content.saveThisChat':'保存此对话',
    'content.clickToSave':'（点击立即保存）',
    'content.imgInvalidSize':'图片大小无效',
    'content.imgUnsupported':'不支持的图片格式',
    'content.imgUnavailable':'图片未能离线保存',
    'content.waitingUrl':'新对话等待网址',
    'content.deleted':'此对话已删除',
    'content.recapturedCount':'已重新采集 {count} 条',
    'content.savedCount':'已保存 {count} 条',
    'content.capturePaused':'采集已暂停',
    'content.waitingRetry':'等待对话 / 点击重试',
    'content.manualMode':'手动保存',
    'content.autoMode':'自动保存',
    'content.pleaseRefresh':'请刷新页面'
  };
  const t=(key,params)=>{
    if(globalThis.MemoI18n?.t)return globalThis.MemoI18n.t(key,params);
    const raw=ZH_FALLBACK[key]||key;
    return params?String(raw).replace(/\{(\w+)\}/g,(_,n)=>params[n]??''):raw;
  };
  let invalidated=false,sidebar,sidebarFrame=null,lastStatus=null;
  function toggleSidebar(close=false){if(sidebar){sidebar.remove();sidebar=null;sidebarFrame=null;return;}if(close||invalidated)return;sidebar=document.createElement('div');sidebar.id='memocat-sidebar';const root=sidebar.attachShadow({mode:'closed'});const frame=document.createElement('iframe');frame.src=chrome.runtime.getURL('sidebar.html');frame.title=t('content.sidebarTitle');frame.style.cssText='display:block;width:100%;height:100%;border:0;background:#f7f8fc';sidebarFrame=frame;sidebar.style.cssText='position:fixed!important;right:0!important;top:0!important;width:min(420px,100vw)!important;height:100dvh!important;z-index:2147483647!important;background:#f7f8fc!important;box-shadow:0 0 0 1px rgba(0,0,0,.05),-4px 0 24px rgba(0,0,0,.08),-2px 0 8px rgba(0,0,0,.04)!important;border-left:1px solid rgba(0,0,0,.08)!important';root.append(frame);document.documentElement.append(sidebar);}
  let config={autoSave:false,enabled:false},timer,maxTimer,inflight=false,again=false,lastSignature='',lastURL=location.href,draftId=crypto.randomUUID(),lastCount=0,retryAt=0,routeVersion=0;
  const supported=()=>typeof MemoCore==='undefined'||Boolean(MemoCore.platformFor(location.href));
  let wasSupported=supported();
  const stale=error=>/extension (?:context|content) invalidated/i.test(error?.message||'');
  const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
  const DEFAULT_WIDGET={edge:'right',offsetX:18,top:18,collapsed:false};
  let widgetState={...DEFAULT_WIDGET},dragging=false,dragMoved=false,suppressClickUntil=0,dragStart=null;
  function normalizeWidget(raw){
    const w=raw&&typeof raw==='object'?raw:{};
    const edge=w.edge==='left'?'left':'right';
    const offsetX=Number.isFinite(w.offsetX)?w.offsetX:DEFAULT_WIDGET.offsetX;
    const top=Number.isFinite(w.top)?w.top:DEFAULT_WIDGET.top;
    return {edge,offsetX,top,collapsed:Boolean(w.collapsed)};
  }
  function stop(){if(invalidated)return;invalidated=true;toggleSidebar(true);config.enabled=false;again=false;clearTimeout(timer);clearTimeout(maxTimer);clearInterval(poll);observer.disconnect();document.removeEventListener('visibilitychange',visible);document.removeEventListener?.('load',onImgLoad,true);window.removeEventListener('popstate',route);window.removeEventListener?.('resize',clampAndApply);setStatusKey('content.extUpdatedRefresh',undefined,'paused');button.disabled=true;}
  const call=async message=>{try{if(invalidated||!chrome.runtime?.id){stop();throw new Error(t('content.extUpdatedRefresh'));}const r=await chrome.runtime.sendMessage(message);if(!r?.ok)throw new Error(r?.error||t('content.extUnavailable'));return r.data;}catch(error){if(stale(error)){stop();throw new Error(t('content.extUpdatedRefresh'));}throw error;}};
  const host=document.createElement('div');host.id='memocat-capture';host.hidden=!wasSupported;const shadow=host.attachShadow({mode:'closed'}),style=document.createElement('style');
  style.textContent=':host{all:initial;position:fixed;right:18px;top:18px;z-index:2147483646;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif}.pill{display:inline-flex;align-items:center;height:36px;padding:0 10px 0 8px;border-radius:18px;background:rgba(255,255,255,.94);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);box-shadow:0 4px 20px rgba(2,4,26,.14),0 0 0 .5px rgba(0,0,0,.08);color:#1f2937;font:500 12.5px/1 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;transition:box-shadow .2s,padding .18s;touch-action:none;user-select:none;cursor:grab}.pill[data-edge="right"]{flex-direction:row-reverse;padding:0 8px 0 10px}.pill.is-dragging{cursor:grabbing;box-shadow:0 10px 28px rgba(2,4,26,.22),0 0 0 .5px rgba(0,0,0,.12)}.pill:hover{box-shadow:0 6px 24px rgba(2,4,26,.18),0 0 0 .5px rgba(0,0,0,.1)}.logo-wrap{position:relative;width:20px;height:20px;flex-shrink:0;display:flex;align-items:center;justify-content:center;cursor:pointer;border:0;background:none;padding:0}.logo-wrap img{width:20px;height:20px;display:block;border-radius:5px;pointer-events:none}.dot{position:absolute;right:-1px;bottom:-1px;width:7px;height:7px;border-radius:50%;background:#28cd41;border:1.5px solid #fff}.dot.paused{background:#ff9500}.expandable{display:inline-flex;align-items:center;gap:6px;max-width:260px;opacity:1;overflow:hidden;margin-left:6px;transition:max-width .2s ease,opacity .16s ease,margin .18s ease}.pill[data-edge="right"] .expandable{margin-left:0;margin-right:6px}.pill.collapsed{padding:0 8px}.pill.collapsed .expandable{max-width:0;opacity:0;margin:0;pointer-events:none}.pill.collapsed:hover,.pill.collapsed:focus-within{padding:0 10px 0 8px}.pill.collapsed[data-edge="right"]:hover,.pill.collapsed[data-edge="right"]:focus-within{padding:0 8px 0 10px}.pill.collapsed:hover .expandable,.pill.collapsed:focus-within .expandable{max-width:260px;opacity:1;margin-left:6px;pointer-events:auto}.pill.collapsed[data-edge="right"]:hover .expandable,.pill.collapsed[data-edge="right"]:focus-within .expandable{margin-left:0;margin-right:6px}.action{border:0;background:transparent;color:inherit;font:inherit;padding:4px 2px;cursor:pointer;white-space:nowrap;display:inline-flex;align-items:center}.action:hover{color:#4c64cb}.action:disabled{opacity:.6;cursor:wait}.status-viewport{width:112px;overflow:hidden;white-space:nowrap;display:inline-flex;align-items:center}.status-track{display:inline-flex;align-items:center;white-space:nowrap;will-change:transform}.status-track.is-scrolling{animation:memocat-marquee var(--marquee-dur,6s) linear infinite}.status-text,.status-dup{display:inline-block;white-space:nowrap}.status-dup{display:none}.status-track.is-scrolling .status-text{padding-right:28px}.status-track.is-scrolling .status-dup{display:inline-block;padding-right:28px}@keyframes memocat-marquee{0%{transform:translateX(0)}100%{transform:translateX(-50%)}}.open-side{border:0;background:#eef2ff;color:#4c64cb;border-radius:10px;padding:4px 8px;font:500 11px/1 inherit;cursor:pointer;white-space:nowrap;flex-shrink:0}.open-side:hover{background:#e0e7ff}.collapse-btn{border:0;background:transparent;color:#94a3b8;width:20px;height:20px;border-radius:10px;padding:0;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;flex-shrink:0;font-size:13px;line-height:1}.collapse-btn:hover{background:#f1f5f9;color:#475569}';
  const wrap=document.createElement('div');wrap.className='pill';wrap.dataset&&(wrap.dataset.edge='right');
  const logoBtn=document.createElement('button');logoBtn.type='button';logoBtn.className='logo-wrap';logoBtn.title=t('content.logoTitle');
  const logoImg=document.createElement('img');logoImg.src=chrome.runtime.getURL('icons/icon64.png');logoImg.alt='';
  const dot=document.createElement('span');dot.className='dot';logoBtn.append(logoImg,dot);
  const expandable=document.createElement('div');expandable.className='expandable';
  const button=document.createElement('span');button.setAttribute?.('role','button');button.tabIndex=0;button.className='action';button.title=t('content.actionTitle');
  const statusViewport=document.createElement('span');statusViewport.className='status-viewport';
  const statusTrack=document.createElement('span');statusTrack.className='status-track';
  const statusText=document.createElement('span');statusText.className='status-text';statusText.textContent=t('content.saveThisChat');
  const statusDup=document.createElement('span');statusDup.className='status-dup';statusDup.setAttribute?.('aria-hidden','true');
  statusTrack.append(statusText,statusDup);statusViewport.append(statusTrack);button.append(statusViewport);
  expandable.append(button);
  logoBtn.onclick=()=>{if(Date.now()<suppressClickUntil)return;toggleSidebar();};
  wrap.append(logoBtn,expandable);shadow.append(style,wrap);document.documentElement.append(host);
  function syncMarquee(){
    if(typeof requestAnimationFrame!=='function')return;
    requestAnimationFrame(()=>{
      if(invalidated)return;
      statusTrack.classList?.remove('is-scrolling');
      statusDup.textContent='';
      const viewW=statusViewport.clientWidth||112;
      const textW=statusText.scrollWidth||0;
      if(textW>viewW+1){
        statusDup.textContent=statusText.textContent;
        statusTrack.style?.setProperty('--marquee-dur',Math.max(4,(textW+28)/34).toFixed(2)+'s');
        statusTrack.classList?.add('is-scrolling');
      }
    });
  }
  let peeking=false,peekTimer;
  function updateCollapsed(){wrap.classList?.toggle('collapsed',!(peeking||dragging));}
  function peek(){peeking=true;updateCollapsed();clearTimeout(peekTimer);peekTimer=setTimeout(()=>{peeking=false;updateCollapsed();},3500);}
  function applyWidget(){
    const vw=typeof window!=='undefined'&&Number.isFinite(window.innerWidth)?window.innerWidth:1280;
    const vh=typeof window!=='undefined'&&Number.isFinite(window.innerHeight)?window.innerHeight:800;
    const h=wrap.getBoundingClientRect?.().height||36;
    const w=wrap.getBoundingClientRect?.().width||36;
    widgetState.top=clamp(Math.round(widgetState.top),8,Math.max(8,vh-h-8));
    widgetState.offsetX=clamp(Math.round(widgetState.offsetX),8,Math.max(8,vw-w-8));
    if(host.style){
      host.style.top=widgetState.top+'px';
      if(widgetState.edge==='left'){host.style.left=widgetState.offsetX+'px';host.style.right='auto';}
      else{host.style.right=widgetState.offsetX+'px';host.style.left='auto';}
    }
    if(wrap.dataset)wrap.dataset.edge=widgetState.edge;
    updateCollapsed();
    syncMarquee();
  }
  function clampAndApply(){if(!dragging)applyWidget();}
  async function saveWidget(){try{await chrome.storage?.local?.set({floatingWidget:widgetState});}catch{}}
  async function loadWidget(){try{const row=await chrome.storage?.local?.get('floatingWidget');if(row?.floatingWidget)widgetState=normalizeWidget(row.floatingWidget);applyWidget();}catch{applyWidget();}}
  wrap.addEventListener?.('click',e=>{if(Date.now()<suppressClickUntil){e.preventDefault();e.stopPropagation();}},true);
  wrap.addEventListener?.('mouseenter',()=>syncMarquee());
  wrap.addEventListener?.('focusin',()=>syncMarquee());
  wrap.addEventListener?.('pointerdown',e=>{
    if(e.button!==0||!host.style||!wrap.getBoundingClientRect)return;
    const rect=wrap.getBoundingClientRect();
    dragging=true;dragMoved=false;updateCollapsed();
    dragStart={x:e.clientX,y:e.clientY,left:rect.left,top:rect.top,w:rect.width,h:rect.height,pid:e.pointerId};
  });
  wrap.addEventListener?.('pointermove',e=>{
    if(!dragging||!dragStart)return;
    const dx=e.clientX-dragStart.x,dy=e.clientY-dragStart.y;
    if(!dragMoved&&Math.hypot(dx,dy)<5)return;
    if(!dragMoved){dragMoved=true;wrap.classList?.add('is-dragging');try{wrap.setPointerCapture?.(dragStart.pid);}catch{}}
    const vw=window.innerWidth||1280,vh=window.innerHeight||800;
    const left=clamp(Math.round(dragStart.left+dx),8,Math.max(8,vw-dragStart.w-8));
    const top=clamp(Math.round(dragStart.top+dy),8,Math.max(8,vh-dragStart.h-8));
    host.style.left=left+'px';host.style.right='auto';host.style.top=top+'px';
  });
  const endDrag=e=>{
    if(!dragging)return;
    const moved=dragMoved;
    dragging=false;dragMoved=false;wrap.classList?.remove('is-dragging');updateCollapsed();
    try{wrap.releasePointerCapture?.(e.pointerId);}catch{}
    if(moved&&wrap.getBoundingClientRect){
      suppressClickUntil=Date.now()+250;
      const rect=wrap.getBoundingClientRect();
      const vw=window.innerWidth||1280,vh=window.innerHeight||800;
      const centerX=rect.left+rect.width/2;
      const edge=centerX<vw/2?'left':'right';
      const offsetX=edge==='left'?rect.left:Math.max(8,vw-rect.right);
      widgetState={...widgetState,edge,offsetX:clamp(Math.round(offsetX),8,Math.max(8,vw-rect.width-8)),top:clamp(Math.round(rect.top),8,Math.max(8,vh-rect.height-8))};
      applyWidget();
      void saveWidget();
    }
    dragStart=null;
  };
  wrap.addEventListener?.('pointerup',endDrag);
  wrap.addEventListener?.('pointercancel',endDrag);
  window.addEventListener?.('resize',clampAndApply);
  function status(text,mode){
    lastStatus={rawText:text,mode};
    const full=text;
    statusText.textContent=full;
    button.title=full+t('content.clickToSave');
    dot.classList?.toggle('paused',mode==='paused'||(!config.autoSave&&mode!=='ok'));
    syncMarquee();peek();
  }
  function setStatusKey(key,params,mode){
    lastStatus={key,params,mode};
    const full=t(key,params);
    statusText.textContent=full;
    button.title=full+t('content.clickToSave');
    dot.classList?.toggle('paused',mode==='paused'||(!config.autoSave&&mode!=='ok'));
    syncMarquee();peek();
  }
  globalThis.MemoI18n?.initLang?.(()=>{
    logoBtn.title=t('content.logoTitle');
    if(sidebarFrame)sidebarFrame.title=t('content.sidebarTitle');
    if(lastStatus){
      if(lastStatus.key)setStatusKey(lastStatus.key,lastStatus.params,lastStatus.mode);
      else status(lastStatus.rawText,lastStatus.mode);
    }else{
      statusText.textContent=t('content.saveThisChat');
      button.title=t('content.actionTitle');
    }
  });
  const imageCache=new Map(),MAX_IMAGE_CACHE=60;
  function cacheImage(key,val){
    if(imageCache.has(key))imageCache.delete(key);
    imageCache.set(key,val);
    if(imageCache.size>MAX_IMAGE_CACHE){const oldest=imageCache.keys().next().value;if(oldest!==undefined)imageCache.delete(oldest);}
  }
  function detectBlobMime(bytes){
    if(bytes.length>=8&&bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71&&bytes[4]===13&&bytes[5]===10&&bytes[6]===26&&bytes[7]===10)return 'image/png';
    if(bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'image/jpeg';
    if(bytes.length>=6){const h=String.fromCharCode(bytes[0],bytes[1],bytes[2],bytes[3],bytes[4],bytes[5]);if(h==='GIF87a'||h==='GIF89a')return 'image/gif';}
    if(bytes.length>=12&&String.fromCharCode(bytes[0],bytes[1],bytes[2],bytes[3])==='RIFF'&&String.fromCharCode(bytes[8],bytes[9],bytes[10],bytes[11])==='WEBP')return 'image/webp';
    return null;
  }
  function bytesToBase64(bytes){
    let bin='';const chunk=0x8000;
    for(let i=0;i<bytes.length;i+=chunk)bin+=String.fromCharCode(...bytes.subarray(i,i+chunk));
    return btoa(bin);
  }
  async function blobToDataUrl(blob){
    const bytes=new Uint8Array(await blob.arrayBuffer());
    if(!bytes.byteLength||bytes.byteLength>16*1024*1024)throw new Error(t('content.imgInvalidSize'));
    const mime=detectBlobMime(bytes);
    if(!mime)throw new Error(t('content.imgUnsupported'));
    return {dataUrl:`data:${mime};base64,${bytesToBase64(bytes)}`,bytes:bytes.byteLength};
  }
  async function compressDataUrl(dataUrl,rawBytesLength=0){
    if(!dataUrl||typeof dataUrl!=='string')return dataUrl;
    const approxBytes=rawBytesLength||Math.floor((dataUrl.length-dataUrl.indexOf(',')-1)*0.75);
    if(dataUrl.startsWith('data:image/gif;')&&approxBytes<=2*1024*1024)return dataUrl;
    if(typeof Image==='undefined'||typeof document?.createElement!=='function')return dataUrl;
    try{
      const img=await new Promise((resolve,reject)=>{
        const el=new Image();
        el.onload=()=>resolve(el);
        el.onerror=()=>reject(new Error('load failed'));
        el.src=dataUrl;
      });
      const w=img.naturalWidth||img.width||0,h=img.naturalHeight||img.height||0;
      if(!w||!h)return dataUrl;
      if(Math.max(w,h)<=1600&&approxBytes<=512*1024)return dataUrl;
      const scale=Math.min(1,1600/Math.max(w,h));
      const canvas=document.createElement('canvas');
      if(!canvas?.getContext)return dataUrl;
      canvas.width=Math.max(1,Math.round(w*scale));
      canvas.height=Math.max(1,Math.round(h*scale));
      const ctx=canvas.getContext('2d');
      if(!ctx)return dataUrl;
      ctx.drawImage(img,0,0,canvas.width,canvas.height);
      let out='';
      try{out=canvas.toDataURL('image/webp',0.86);}catch{}
      if(!out||!out.startsWith('data:image/webp')){try{out=canvas.toDataURL('image/jpeg',0.86);}catch{}}
      if(out&&out.startsWith('data:image/')&&out.length<dataUrl.length)return out;
    }catch{}
    return dataUrl;
  }
  function elementToDataUrl(el){
    if(!el||!el.complete||!(el.naturalWidth>0)||typeof document?.createElement!=='function')return null;
    try{
      const w=el.naturalWidth,h=el.naturalHeight,scale=Math.min(1,1600/Math.max(w,h));
      const canvas=document.createElement('canvas');
      if(!canvas?.getContext)return null;
      canvas.width=Math.max(1,Math.round(w*scale));
      canvas.height=Math.max(1,Math.round(h*scale));
      const ctx=canvas.getContext('2d');
      if(!ctx)return null;
      ctx.drawImage(el,0,0,canvas.width,canvas.height);
      let out='';
      try{out=canvas.toDataURL('image/webp',0.86);}catch{}
      if(!out||!out.startsWith('data:image/webp')){try{out=canvas.toDataURL('image/png');}catch{}}
      return out&&out.startsWith('data:image/')&&out!=='data:,'?out:null;
    }catch{return null;}
  }
  async function materializeImage(img,el,retryFailed=false){
    const cacheKey=img.source||(img.dataUrl?MemoCore.hash(img.dataUrl):'');
    if(cacheKey&&imageCache.has(cacheKey)){
      const cached=imageCache.get(cacheKey);
      if(cached.dataUrl||!retryFailed)return {...cached,alt:img.alt||cached.alt};
    }
    if(img.dataUrl){
      const compressed=await compressDataUrl(img.dataUrl);
      const out={dataUrl:compressed,alt:img.alt,source:img.source||'data:'+MemoCore.hash(compressed)};
      if(cacheKey)cacheImage(cacheKey,out);
      return out;
    }
    let dataUrl=null,bytesLen=0;
    if(img.source?.startsWith('blob:')&&typeof fetch==='function'){
      try{const r=await fetch(img.source);if(r.ok){const conv=await blobToDataUrl(await r.blob());dataUrl=conv.dataUrl;bytesLen=conv.bytes;}}catch{}
    }
    if(!dataUrl&&el&&!/\.gif(?:[?#]|$)/i.test(img.source||'')){
      dataUrl=elementToDataUrl(el);
    }
    if(!dataUrl&&img.source?.startsWith('https://')&&typeof fetch==='function'){
      try{const r=await fetch(img.source,{credentials:'include'});if(r.ok){const conv=await blobToDataUrl(await r.blob());dataUrl=conv.dataUrl;bytesLen=conv.bytes;}}catch{}
    }
    if(!dataUrl&&img.source?.startsWith('https://')){
      try{const r=await call({type:'fetchImage',url:img.source});if(r?.dataUrl){dataUrl=r.dataUrl;bytesLen=r.bytes||0;}}catch{}
    }
    if(dataUrl){
      const compressed=await compressDataUrl(dataUrl,bytesLen);
      const out={dataUrl:compressed,alt:img.alt,source:img.source};
      if(cacheKey)cacheImage(cacheKey,out);
      return out;
    }
    const failed={alt:img.alt,source:img.source,unavailable:true,reason:t('content.imgUnavailable')};
    if(cacheKey)cacheImage(cacheKey,failed);
    return failed;
  }
  async function capture(manual=false,{replace=false,targetDraftId=''}={}){route();if(!supported())return {paused:true};if(inflight){again=true;return {busy:true};}if(manual&&!config.enabled){await refresh();if(invalidated)return {error:t('content.extUpdatedRefresh')};if(inflight){again=true;return {busy:true};}}if(!config.enabled||!manual&&!config.autoSave)return {paused:true};if(!manual&&(document.hidden||Date.now()<retryAt))return {paused:true};
    if(!manual&&MemoAdapters.streaming(document)){schedule();return {streaming:true};}
    inflight=true;button.disabled=true;try{
      if(!manual&&!MemoCore.conversationKey(location.href)){setStatusKey('content.waitingUrl');return {draft:true};}
      const version=routeVersion;const useDraftId=targetDraftId||draftId;const imageElements=new Map();const conversation=MemoAdapters.extract(document,location.href,useDraftId,{imageElements});
      const signature=MemoCore.hash(JSON.stringify([conversation.id,conversation.title,conversation.messages.map(m=>[m.id,m.role,m.text,(m.images||[]).map(i=>[i.source||'',i.alt||''])])]));
      if(!manual&&!replace&&signature===lastSignature)return {unchanged:true,count:lastCount};
      if(conversation.messages.some(m=>m.images?.length)){
        const retryFailed=manual||replace;
        conversation.messages=await Promise.all(conversation.messages.map(async m=>m.images?.length?{...m,images:await Promise.all(m.images.map(img=>materializeImage(img,imageElements.get(img.source),retryFailed)))}:m));
      }
      const result=await call({type:'observe',conversation,manual,replace});if(version!==routeVersion||conversation.url!==MemoCore.canonicalURL(location.href)||result.stale){route();schedule();return {stale:true};}if(!result.paused){lastSignature=signature;lastCount=result.count||0;setStatusKey(result.suppressed?'content.deleted':replace?'content.recapturedCount':'content.savedCount',{count:lastCount},result.suppressed?'paused':'ok');}else setStatusKey('content.capturePaused',undefined,'paused');return result;
    }catch(e){if(invalidated)return {error:t('content.extUpdatedRefresh')};if(manual)status(e.message);else setStatusKey('content.waitingRetry');retryAt=Date.now()+10000;if(manual)throw e;return {error:e.message};}
    finally{inflight=false;button.disabled=invalidated;if(again&&!invalidated){again=false;schedule();}}
  }
  function schedule(){if(invalidated||!supported()||!config.autoSave||!config.enabled)return;clearTimeout(timer);timer=setTimeout(run,1600);if(!maxTimer)maxTimer=setTimeout(run,12000);}
  function run(){clearTimeout(timer);clearTimeout(maxTimer);maxTimer=null;void capture();}
  button.onclick=()=>{if(Date.now()<suppressClickUntil)return;void capture(true).catch(()=>{});};
  const onImgLoad=e=>{if(e?.target?.tagName==='IMG'&&supported()){const src=String(e.target.currentSrc||e.target.src||'').trim();if(src&&!imageCache.get(src)?.dataUrl){if(imageCache.get(src)?.unavailable)imageCache.delete(src);lastSignature='';}schedule();}};
  document.addEventListener?.('load',onImgLoad,true);
  const observer=new MutationObserver(mutations=>{route();if(!supported())return;if(mutations.every(m=>m.target===host||host.contains(m.target)))return;schedule();});observer.observe(document.body||document.documentElement,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['src','srcset']});
  function route(){if(location.href===lastURL)return;lastURL=location.href;routeVersion++;retryAt=0;lastCount=0;clearTimeout(timer);clearTimeout(maxTimer);maxTimer=null;draftId=crypto.randomUUID();lastSignature='';const nowSupported=supported(),prevSupported=wasSupported;wasSupported=nowSupported;if(!nowSupported){host.hidden=true;toggleSidebar(true);config.enabled=false;return;}setStatusKey('content.saveThisChat');if(!prevSupported){void refresh();return;}schedule();}
  const poll=setInterval(()=>{try{if(!chrome.runtime?.id){stop();return;}}catch(error){if(stale(error)){stop();return;}throw error;}route();},500);
  const refresh=async()=>{if(!supported()){host.hidden=true;config={autoSave:false,enabled:false};return;}try{config=await call({type:'captureSettings'});host.hidden=!config.enabled;if(!config.autoSave)setStatusKey('content.manualMode',undefined,'paused');else{setStatusKey('content.autoMode',undefined,'ok');schedule();}applyWidget();}catch{if(!invalidated)setStatusKey('content.pleaseRefresh',undefined,'paused');}};
  try{chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local'&&changes.settings)void refresh();if(area==='local'&&changes.floatingWidget?.newValue&&!dragging){widgetState=normalizeWidget(changes.floatingWidget.newValue);applyWidget();}});
  chrome.runtime.onMessage.addListener((message,sender,respond)=>{if(sender.id!==chrome.runtime.id)return false;if(message.type==='toggleSidebar'||message.type==='closeSidebar'){if(!supported()&&message.type==='toggleSidebar'){respond({ok:false});return false;}toggleSidebar(message.type==='closeSidebar');respond({ok:true});return false;}if(message.type!=='captureNow')return false;void capture(true,{replace:message.replace===true,targetDraftId:typeof message.draftId==='string'?message.draftId:''}).then(data=>respond(data),error=>respond({error:error.message}));return true;});}catch(error){if(stale(error))stop();else throw error;}
  function visible(){if(!document.hidden&&supported()){route();schedule();}}
  document.addEventListener('visibilitychange',visible);window.addEventListener('popstate',route);
  window.addEventListener('pagehide',()=>{clearInterval(poll);clearTimeout(timer);clearTimeout(maxTimer);observer.disconnect();document.removeEventListener?.('load',onImgLoad,true);window.removeEventListener?.('resize',clampAndApply);},{once:true});
  void loadWidget();
  void refresh();
})();
