import {call,element as el,download,platform,date,initTheme,themeLabels} from './ui-api.js';
const $=id=>document.getElementById(id);
const t=(k,p)=>MemoI18n.t(k,p);
let state,selected=null,current=null,offset=0,listing=0,reading=0,loadTimer,quickRange='';

const themeApi=initTheme((pref,effective)=>{
  const label=$('library-theme-label');
  if(label)label.textContent=themeLabels[pref];
  const select=$('library-theme-select');
  if(select&&select.value!==pref)select.value=pref;
  const icon=$('library-theme-toggle')?.querySelector('.theme-icon');
  if(icon){
    icon.innerHTML=effective==='dark'
      ?'<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>'
      :'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41"/>';
  }
});

$('library-theme-toggle').onclick=async()=>{
  const next=await themeApi.cycle();
  toast(t('theme.switched',{label:themeLabels[next.pref]}));
};
$('library-theme-select').onchange=async e=>{
  await themeApi.set(e.target.value);
  toast(t('theme.switched',{label:themeLabels[e.target.value]}));
};

const toast=message=>{
  $('toast').textContent=message;
  $('toast').hidden=false;
  clearTimeout(toast.timer);
  toast.timer=setTimeout(()=>{$('toast').hidden=true;},4500);
};

async function action(button,fn){
  if(button)button.disabled=true;
  try{return await fn();}
  catch(e){toast(e.message);}
  finally{if(button)button.disabled=false;}
}

function formatBytes(bytes){
  if(!Number.isFinite(bytes)||bytes<=0)return '0 B';
  if(bytes<1024)return bytes+' B';
  if(bytes<1048576)return (bytes/1024).toFixed(2)+' KB';
  return (bytes/1048576).toFixed(2)+' MB';
}

function formatDay(iso){
  if(!iso)return '';
  const d=new Date(iso);
  if(Number.isNaN(d.getTime()))return '';
  return MemoI18n.formatDateOnly(d);
}

function formatPromptText(c){
  let qNum=0;
  const turns=c.messages.map(m=>{
    const imgs=(m.images||[]).map(i=>`${t('err.imagePreviewTag').replace(/\]$/,'')}: ${(i.alt||t('sidebar.imageAltDefault')).replace(/[\r\n\]]+/g,' ')}]`).join('\n');
    const text=[m.text,imgs].filter(Boolean).join('\n');
    return `${m.role==='user'?`[${t('sidebar.questionNum',{num:++qNum})}]`:`[${t('sidebar.aiReply')}]`}\n${text}`;
  }).join('\n\n');
  return `${t('sidebar.promptHeader',{platform:platform(c.platform)})}\n\n<conversation_context title="${c.title||t('sidebar.untitled')}" url="${c.url||''}">\n${turns}\n</conversation_context>\n\n${t('sidebar.promptFooter')}`;
}

function openImageLightbox(img){
  let box=document.getElementById('image-lightbox');
  if(!box){
    box=el('div','image-lightbox');box.id='image-lightbox';box.hidden=true;
    const inner=el('div','image-lightbox-card');
    const full=document.createElement('img');full.className='image-lightbox-img';
    const bar=el('div','image-lightbox-bar');
    const dlBtn=el('button','secondary',t('sidebar.downloadImage'));dlBtn.type='button';
    const closeBtn=el('button','secondary',t('sidebar.closeBtn'));closeBtn.type='button';
    bar.append(dlBtn,closeBtn);inner.append(full,bar);box.append(inner);
    document.body.append(box);
    const close=()=>{box.hidden=true;document.removeEventListener('keydown',onKey);};
    const onKey=e=>{if(e.key==='Escape')close();};
    box._open=(src,alt)=>{
      dlBtn.textContent=t('sidebar.downloadImage');
      closeBtn.textContent=t('sidebar.closeBtn');
      full.src=src;full.alt=alt||t('sidebar.imageAltDefault');
      dlBtn.onclick=()=>{
        const ext=/^data:image\/([a-z0-9]+)/i.exec(src)?.[1]?.replace('jpeg','jpg')||'png';
        const a=document.createElement('a');a.href=src;a.download=filename(alt||'memocat-image')+'.'+ext;a.click();
      };
      box.hidden=false;
      document.addEventListener('keydown',onKey);
      closeBtn.focus();
    };
    closeBtn.onclick=close;
    box.onclick=e=>{if(e.target===box)close();};
  }
  box._open(img.dataUrl,img.alt);
}

function renderMessageImages(images){
  const wrap=el('div','message-images');
  for(const img of images){
    const fig=el('figure','message-image');
    if(img.dataUrl&&img.dataUrl.startsWith('data:image/')){
      const altText=img.alt||t('sidebar.imageAltDefault');
      const btn=el('button','image-thumb-btn');btn.type='button';btn.title=t('sidebar.zoomImageTitle');btn.setAttribute('aria-label',t('sidebar.zoomImageAria',{alt:altText}));
      const elImg=document.createElement('img');elImg.src=img.dataUrl;elImg.alt=altText;elImg.loading='lazy';
      btn.append(elImg);
      btn.onclick=()=>openImageLightbox(img);
      fig.append(btn);
    }else{
      fig.classList.add('image-unavailable');
      fig.append(el('strong','',img.alt||t('sidebar.imageAltDefault')),el('small','',img.reason||t('content.imgUnavailable')));
    }
    wrap.append(fig);
  }
  return wrap;
}

function appendHighlighted(container,text,query){
  const clean=String(text||'');
  const q=String(query||'').trim();
  if(!q){container.textContent=clean;return;}
  const terms=[...new Set(q.split(/\s+/).filter(Boolean))].sort((a,b)=>b.length-a.length);
  if(!terms.length){container.textContent=clean;return;}
  const esc=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const re=new RegExp(terms.map(esc).join('|'),'giu');
  let last=0;
  for(const m of clean.matchAll(re)){
    if(m.index>last)container.append(document.createTextNode(clean.slice(last,m.index)));
    container.append(el('mark','search-hit',m[0]));
    last=m.index+m[0].length;
  }
  if(last<clean.length)container.append(document.createTextNode(clean.slice(last)));
}

let currentPage='library';
function route(){
  const raw=location.hash.slice(1);
  const page=['connections','settings'].includes(raw)?raw:'library';
  currentPage=page;
  $('archive').hidden=page!=='library';
  $('connections').hidden=page!=='connections';
  $('settings').hidden=page!=='settings';
  const titles={library:t('library.navLibrary'),connections:t('library.navConnections'),settings:t('library.navSettings')};
  $('page-title').textContent=titles[page];
  for(const a of document.querySelectorAll('[data-nav]')){
    const active=a.dataset.nav===page;
    a.classList.toggle('active',active);
    if(active)a.setAttribute('aria-current','page');
    else a.removeAttribute('aria-current');
  }
}
window.addEventListener('hashchange',route);
route();

function renderStateUI(){
  if(!state)return;
  const {conversations=0,todayNew=0,messages=0,platforms=0,bytes=0}=state.stats||{};
  $('summary').textContent=t('library.summaryText',{convs:conversations,msgs:messages,plats:platforms});
  $('nav-count').textContent=String(conversations);
  $('stat-conversations').textContent=String(conversations);
  $('stat-today').textContent=String(todayNew);
  $('stat-messages').textContent=String(messages);
  $('stat-storage').textContent=formatBytes(bytes);

  const autoSave=Boolean(state.settings.autoSave);
  $('capture-status').textContent=t(autoSave?'library.captureAuto':'library.captureManual');
  $('capture-status').classList.toggle('active',autoSave);
  $('auto-save').checked=autoSave;
  $('platform-global-paused').hidden=autoSave;
  $('extension-id').value=state.extensionId||'';
  $('about-version').textContent=state.version||'0.6.0';
  $('sidebar-version').textContent=`MemoCat · ${state.version||'0.6.0'}`;
  syncPlatformFilter(state.platformCounts||{});

  for(const input of document.querySelectorAll('[data-platform]')){
    const pid=input.dataset.platform;
    const enabled=state.settings.platforms[pid]!==false;
    input.checked=enabled;
    input.closest('.platform-card')?.classList.toggle('is-off',!enabled);
  }

  const s=state.settings.sync||{};
  const v=state.syncState||{};
  const connected=Boolean(s.enabled&&s.token);
  if(document.activeElement!==$('sync-url'))$('sync-url').value=s.url||'http://127.0.0.1:3792';
  $('sync-token').value=s.token||'';
  $('sync-enabled').checked=Boolean(s.enabled);
  $('conn-saved-count').textContent=t('sidebar.savedSummary',{count:conversations});
  $('connect-app').textContent=t(connected?'library.reconnectAndSync':'sidebar.connectAndSyncBtn');
  $('open-desktop-web').hidden=!connected;
  $('disconnect-app').hidden=!connected&&!s.enabled;
  $('sync-badge').textContent=t(connected?'library.badgeConnected':'library.badgePending');
  $('nav-sync-dot').classList.toggle('connected',connected);
  $('sidebar-sync-tag').textContent=t(connected?'library.sidebarConnectedTag':'library.sidebarLocalTag');
  $('sidebar-sync-desc').textContent=connected
    ? t('library.sidebarConnectedDesc',{url:s.url})
    : t('library.sidebarLocalDesc');
  $('sync-state').textContent=!s.enabled
    ? t('library.syncStateOff')
    : v.error
      ? t('library.syncStateError',{error:v.error,pending:v.pending||0})
      : v.lastSync
        ? t('library.syncStateLast',{url:s.url,time:date(v.lastSync),pending:v.pending||0})
        : t('library.syncStateReady',{url:s.url,pending:v.pending||0});

  const maxBytes=1024*1024*1024;
  $('settings-storage-usage').textContent=`${formatBytes(bytes)} / 1 GB`;
  $('settings-storage-fill').style.width=`${Math.min(100,Math.max(bytes>0?1:0,(bytes/maxBytes)*100))}%`;
}

async function refreshState(){
  state=await call('state');
  renderStateUI();
}

async function list(append=false){
  const request=++listing;
  if(!append)offset=0;
  const from=$('from').value,to=$('to').value,q=$('search').value.trim();
  if(from&&to&&from>to){toast(t('sidebar.dateRangeError'));return;}
  $('date-filter-badge').hidden=!from&&!to;

  const data=await call('list',{q,platform:$('platform-filter').value,from,to,offset});
  if(request!==listing)return;
  if(!append)$('conversation-list').replaceChildren();
  $('result-count').textContent=t('library.resultCount',{count:data.total});

  if(!data.items.length&&!append){
    const empty=el('div','list-empty');
    empty.append(
      el('strong','',t(q||from||to||$('platform-filter').value?'library.emptyNoMatch':'library.emptyLibrary')),
      el('p','',t('library.emptyGuide'))
    );
    $('conversation-list').append(empty);
  }

  for(const c of data.items){
    const isSelected=c.id===selected;
    const isCurrent=Boolean(state?.activeId&&state.activeId===c.id);
    const button=el('button','conversation'+(isSelected?' selected':''));
    button.dataset.id=c.id;
    button.setAttribute('aria-pressed',String(isSelected));

    const titleNode=el('strong','');
    appendHighlighted(titleNode,c.title||t('sidebar.untitled'),q);

    const previewNode=el('p','');
    appendHighlighted(previewNode,c.preview||t('sidebar.noContent'),q);

    const metaRow=el('div','conv-card-meta');
    const metaLeft=el('div','conv-meta-left');
    const pBadge=el('span','platform-label');
    const pIcon=el('img');
    pIcon.src=`icons/platforms/${c.platform}.png`;
    pIcon.alt='';
    pBadge.append(pIcon,document.createTextNode(platform(c.platform)));

    const msgBadge=el('span','conv-msg-badge',`💬 ${c.count}`);
    metaLeft.append(pBadge,msgBadge);
    if(isCurrent){
      metaLeft.append(el('span','conv-current-tag',t('sidebar.currentBadge')));
    }
    metaRow.append(metaLeft,el('span','',formatDay(c.updatedAt)));

    button.append(titleNode,previewNode,metaRow);
    button.onclick=()=>{void show(c.id).catch(e=>toast(e.message));};
    $('conversation-list').append(button);
  }

  offset+=data.items.length;
  $('more').hidden=offset>=data.total;
}

async function show(id){
  const request=++reading,c=await call('read',{id});
  if(request!==reading)return;
  if(!c){toast(t('library.noExist'));await refresh();return;}
  selected=id;
  current=c;
  for(const b of document.querySelectorAll('.conversation')){
    b.classList.toggle('selected',b.dataset.id===id);
    b.setAttribute('aria-pressed',String(b.dataset.id===id));
  }

  const header=el('header','detail-header');
  const pTag=el('span','platform-label');
  const pImg=el('img');
  pImg.src=`icons/platforms/${c.platform}.png`;
  pImg.alt='';
  pTag.append(pImg,document.createTextNode(platform(c.platform)));

  const titleBar=el('div','detail-title-bar');
  const h2=el('h2','',c.title||t('sidebar.untitled'));
  h2.title=t('library.renameTitleAttr');
  const titleInput=el('input','detail-title-input');
  titleInput.type='text';
  titleInput.value=c.title||'';
  titleInput.hidden=true;
  const editBtn=el('button','secondary',t('library.renameBtn'));
  editBtn.type='button';

  const saveTitle=async()=>{
    if(titleInput.hidden)return;
    const next=titleInput.value.trim();
    titleInput.hidden=true;
    h2.hidden=false;
    editBtn.textContent=t('library.renameBtn');
    if(!next||next===c.title)return;
    const updated=await call('rename',{id:c.id,title:next});
    current=updated;
    h2.textContent=updated.title;
    await list();
    toast(t('library.titleUpdated'));
  };
  const startEdit=()=>{
    titleInput.value=current.title||'';
    h2.hidden=true;
    titleInput.hidden=false;
    editBtn.textContent=t('library.saveTitleBtn');
    titleInput.focus();
    titleInput.select();
  };
  h2.ondblclick=startEdit;
  editBtn.onclick=()=>{if(titleInput.hidden)startEdit();else void action(editBtn,saveTitle);};
  titleInput.onkeydown=e=>{
    if(e.key==='Enter'){e.preventDefault();void saveTitle();}
    if(e.key==='Escape'){e.preventDefault();titleInput.hidden=true;h2.hidden=false;editBtn.textContent=t('library.renameBtn');}
  };
  titleBar.append(h2,titleInput);

  const metaBar=el('div','detail-meta-bar');
  const metaInfo=el('div','detail-meta-info');
  metaInfo.append(pTag,el('span','',t('library.detailMeta',{count:c.messages.length,date:date(c.updatedAt)})));

  const actions=el('div','actions');
  const copyPrompt=el('button','primary',t('sidebar.copyPrompt'));
  copyPrompt.type='button';
  copyPrompt.id='detail-copy-prompt';
  const recapture=el('button','secondary',t('sidebar.recapture'));
  recapture.type='button';
  recapture.id='detail-recapture';
  const source=el('a','secondary',t('library.openOrigLink'));
  source.href=c.url;
  source.target='_blank';
  source.rel='noopener noreferrer';
  const copy=el('button','secondary',t('sidebar.copy'));
  const md=el('button','secondary','Markdown');
  const json=el('button','secondary','JSON');
  const remove=el('button','danger-text',t('sidebar.delete'));
  copyPrompt.onclick=()=>action(copyPrompt,async()=>{await navigator.clipboard.writeText(formatPromptText(current));toast(t('sidebar.copiedPrompt'));});
  recapture.onclick=()=>action(recapture,async()=>{
    recapture.textContent=t('library.recapturingBtn');
    try{
      const r=await call('recapture',{id:current.id});
      if(r?.captured){
        await refresh();
        toast(t('sidebar.recapturedMsg',{count:r.count||0}));
      }else if(r?.opened){
        toast(t('sidebar.recaptureOpened'));
      }
    }finally{
      recapture.textContent=t('sidebar.recapture');
    }
  });
  copy.onclick=()=>action(copy,async()=>{await navigator.clipboard.writeText(MemoCore.markdown(current));toast(t('sidebar.copiedChat'));});
  md.onclick=()=>download(MemoCore.markdown(current),filename(current.title)+'.md','text/markdown');
  json.onclick=()=>action(json,()=>exportBackup([current.id]));
  remove.onclick=()=>action(remove,async()=>{
    if(!await confirm(t('library.deleteTitle'),t('library.deleteDesc')))return;
    await call('delete',{id:current.id});
    selected=null;
    current=null;
    ++reading;
    $('detail').replaceChildren(el('div','empty',t('library.deletedDetailEmpty')));
    await refresh();
    toast(t('library.deletedToast'));
  });
  actions.append(copyPrompt,editBtn,recapture,source,copy,md,json,remove);
  metaBar.append(metaInfo,actions);
  header.append(titleBar,metaBar);
  $('detail').replaceChildren(header);

  const q=$('search').value.trim();
  const messages=el('div','messages');
  let qNum=0;
  for(const m of c.messages){
    const isUser=m.role==='user';
    const row=el('section','message '+m.role);
    const avatar=el('span','message-avatar',t(isUser?'library.avatarUser':'library.avatarAi'));
    avatar.setAttribute('aria-hidden','true');
    const bubbleWrap=el('div','message-bubble');
    const head=el('div','message-head'),headLeft=el('div','message-head-left');
    headLeft.append(
      el('div','message-label',isUser?t('sidebar.questionNum',{num:++qNum}):t('library.platformReply',{name:platform(c.platform)})),
      el('span','message-time',date(m.at||c.updatedAt))
    );
    const msgCopy=el('button','msg-copy-btn',t('sidebar.copy'));
    msgCopy.type='button';
    const msgCopyText=[m.text,...(m.images||[]).map(i=>`${t('err.imagePreviewTag').replace(/\]$/,'')}: ${i.alt||t('sidebar.imageAltDefault')}]`)].filter(Boolean).join('\n\n');
    msgCopy.onclick=()=>action(msgCopy,async()=>{await navigator.clipboard.writeText(msgCopyText);toast(t('sidebar.copiedMsg'));});
    head.append(headLeft,msgCopy);

    const bubble=el('div','message-body');
    if(m.text||!m.images?.length){
      const needsCollapse=!q&&m.text.length>600;
      const textNode=el('div','message-text'+(needsCollapse?' collapsed':''));
      appendHighlighted(textNode,m.text,q);
      bubble.append(textNode);

      if(needsCollapse){
        const expandBtn=el('button','msg-expand-btn',t('library.expandFull'));
        expandBtn.type='button';
        expandBtn.onclick=()=>{
          const collapsed=textNode.classList.toggle('collapsed');
          expandBtn.textContent=t(collapsed?'library.expandFull':'library.collapse');
        };
        bubble.append(expandBtn);
      }
    }
    if(m.images?.length){
      bubble.append(renderMessageImages(m.images));
    }
    bubbleWrap.append(head,bubble);
    row.append(avatar,bubbleWrap);
    messages.append(row);
  }
  $('detail').append(messages);
  $('detail').scrollTop=0;
}

function filename(value){
  return value.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,100)||'conversation';
}

async function exportBackup(ids){
  const backup=await call('export',{ids});
  download(JSON.stringify(backup,null,2),'memocat-'+new Date().toISOString().slice(0,10)+'.json');
  toast(t('sidebar.exportedCount',{count:backup.conversations.length}));
}

async function exportMarkdownAll(){
  const backup=await call('export');
  const md=backup.conversations.map(c=>MemoCore.markdown(c)).join('\n\n====================\n\n');
  download(md||t('sidebar.emptyExportMd'),'memocat-'+new Date().toISOString().slice(0,10)+'.md','text/markdown');
  toast(t('sidebar.mergedExportedCount',{count:backup.conversations.length}));
}

function confirm(title,description,okLabel=t('sidebar.confirmDeleteOk')){
  $('confirm-title').textContent=title;
  $('confirm-description').textContent=description;
  const dialog=$('confirm-dialog');
  dialog.querySelector('[value=confirm]').textContent=okLabel;
  dialog.returnValue='';
  dialog.showModal();
  return new Promise(resolve=>dialog.addEventListener('close',()=>resolve(dialog.returnValue==='confirm'),{once:true}));
}

async function refresh(){
  await refreshState();
  await list();
  if(current)await show(current.id);
}

// 平台快速筛选胶囊与下拉同步
let lastPlatformFilterSig=null;
function renderLibraryPlatformPills(active,counts){
  const host=$('library-platform-pills');
  if(!host)return;
  const val=$('platform-filter').value||'';
  host.replaceChildren();
  if(!active.length)return;
  const totalCount=active.reduce((s,p)=>s+(counts[p.id]||0),0);
  const makePill=(pid,text)=>{
    const btn=el('button','platform-pill'+(val===pid?' active':''),text);
    btn.type='button';
    btn.dataset.platform=pid;
    btn.onclick=()=>{
      $('platform-filter').value=pid;
      updateLibraryPillActive();
      void list().catch(e=>toast(e.message));
    };
    return btn;
  };
  host.append(makePill('',t('library.allPillCount',{count:totalCount})));
  for(const p of active)host.append(makePill(p.id,`${platform(p.id)} (${counts[p.id]||0})`));
}
function updateLibraryPillActive(){
  const val=$('platform-filter').value||'';
  for(const btn of document.querySelectorAll('#library-platform-pills .platform-pill')){
    btn.classList.toggle('active',(btn.dataset.platform||'')===val);
  }
}
function syncPlatformFilter(counts={}){
  const active=MemoCore.platforms.filter(p=>(counts[p.id]||0)>0);
  const sig=active.map(p=>`${p.id}:${counts[p.id]}`).join(',');
  if(sig===lastPlatformFilterSig)return;
  lastPlatformFilterSig=sig;
  const select=$('platform-filter'),prev=select.value;
  const allOpt=el('option','',t('sidebar.allPlatforms'));allOpt.value='';
  select.replaceChildren(allOpt);
  for(const p of active){
    const option=el('option','',platform(p.id));
    option.value=p.id;
    select.append(option);
  }
  if(prev&&active.some(p=>p.id===prev))select.value=prev;
  else if(prev){select.value='';void list().catch(e=>toast(e.message));}
  renderLibraryPlatformPills(active,counts);
}

function buildPlatformSettings(){
  const host=$('platform-settings');
  host.replaceChildren();
  for(const p of MemoCore.platforms){
    const pname=platform(p.id);
    const row=el('label','platform-card');
    const info=el('span','platform-card-info');
    const logo=el('img','platform-card-logo');
    logo.src=`icons/platforms/${p.id}.png`;
    logo.alt='';
    const text=el('span','platform-card-text');
    text.append(el('strong','',pname),el('small','',new URL(p.url).hostname));
    info.append(logo,text);

    const input=el('input');
    input.type='checkbox';
    input.dataset.platform=p.id;
    input.setAttribute('role','switch');
    input.setAttribute('aria-label',t('library.platformCaptureAria',{name:pname}));
    input.onchange=()=>action(input,async()=>{
      const old=state.settings.platforms[p.id];
      try{
        await call('settings',{patch:{platforms:{[p.id]:input.checked}}});
        await refreshState();
      }catch(e){
        input.checked=old;
        throw e;
      }
    });
    row.append(info,input);
    host.append(row);
  }
}
buildPlatformSettings();

function applyQuickDays(days,tag){
  if(!days){
    $('from').value='';
    $('to').value='';
    quickRange='';
  }else{
    const end=new Date(),start=new Date();
    start.setDate(end.getDate()-days);
    const fmt=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    $('from').value=fmt(start);
    $('to').value=fmt(end);
    quickRange=tag;
  }
  $('quick-week').classList.toggle('active',quickRange==='week');
  $('quick-month').classList.toggle('active',quickRange==='month');
  void list().catch(e=>toast(e.message));
}
$('quick-week').onclick=()=>applyQuickDays(7,'week');
$('quick-month').onclick=()=>applyQuickDays(30,'month');
$('quick-clear').onclick=()=>applyQuickDays(0,'');

$('auto-save').onchange=()=>action($('auto-save'),async()=>{
  try{await call('settings',{patch:{autoSave:$('auto-save').checked}});}
  finally{await refreshState();}
});
$('sync-form').onsubmit=e=>{
  e.preventDefault();
  void action(e.submitter||$('connect-app'),async()=>{
    const result=await call('connect',{url:$('sync-url').value.trim()});
    await refreshState();
    toast(t('library.connectedHandoff',{sent:result.syncState.sent}));
  });
};
$('open-desktop-web').onclick=()=>{
  const url=state?.settings?.sync?.url||'http://127.0.0.1:3792';
  chrome.tabs.create({url:url+'/#pipeline'});
};
$('sync-enabled').onchange=()=>action($('sync-enabled'),async()=>{
  const enabled=$('sync-enabled').checked;
  try{
    if(enabled){
      const result=await call('connect',{url:$('sync-url').value.trim()});
      toast(t('library.syncEnabledHandoff',{sent:result.syncState.sent}));
    }else{
      await call('settings',{patch:{sync:{enabled:false,url:$('sync-url').value.trim(),token:state.settings.sync.token}}});
      toast(t('library.bgSyncPaused'));
    }
  }finally{
    await refreshState();
  }
});
$('disconnect-app').onclick=()=>action($('disconnect-app'),async()=>{
  await call('disconnect');
  await refreshState();
  toast(t('library.disconnectedLocal'));
});
$('sync-now').onclick=()=>action($('sync-now'),async()=>{
  const s=state.settings.sync;
  const result=!s.enabled||!s.token?(await call('connect',{url:$('sync-url').value.trim()})).syncState:await call('sync');
  await refreshState();
  toast(t('library.handoffCount',{sent:result.sent}));
});
$('clear').onclick=()=>action($('clear'),async()=>{
  if(!await confirm(t('library.clearLibraryTitle'),t('library.clearLibraryDesc'),t('sidebar.clearAllOk')))return;
  await call('clear');
  selected=null;
  current=null;
  ++reading;
  $('detail').replaceChildren(el('div','empty',t('library.clearedLibraryEmpty')));
  await refresh();
  toast(t('library.clearedLibraryToast'));
});
$('search').oninput=()=>{
  clearTimeout(loadTimer);
  loadTimer=setTimeout(()=>{void list().catch(e=>toast(e.message));},180);
};
for(const id of ['platform-filter','from','to']){
  $(id).onchange=()=>{
    if(id==='from'||id==='to'){
      quickRange='';
      $('quick-week').classList.remove('active');
      $('quick-month').classList.remove('active');
    }else{
      updateLibraryPillActive();
    }
    void list().catch(e=>toast(e.message));
  };
}
$('more').onclick=()=>action($('more'),()=>list(true));
$('refresh').onclick=()=>action($('refresh'),refresh);
for(const id of ['export-all','settings-export'])$(id).onclick=()=>action($(id),()=>exportBackup());
$('settings-export-md').onclick=()=>action($('settings-export-md'),exportMarkdownAll);
for(const id of ['import','settings-import'])$(id).onclick=()=>$('import-file').click();
$('import-file').onchange=async()=>{
  const file=$('import-file').files[0];
  if(!file)return;
  await action($('import'),async()=>{
    if(file.size>64*1024*1024)throw new Error(t('library.importTooLarge'));
    const backup=JSON.parse(await file.text());
    if(!await confirm(t('library.importConfirmTitle'),t('library.importConfirmDesc'),t('library.confirmImportBtn')))return;
    const count=await call('import',{backup});
    await refresh();
    toast(t('library.mergedCount',{count}));
  });
  $('import-file').value='';
};

const langApi=MemoI18n.initLang((pref)=>{
  document.title=t('library.docTitle');
  const sel=$('library-lang-select');
  if(sel&&sel.value!==pref)sel.value=pref;
  route();
  themeApi.refresh();
  buildPlatformSettings();
  lastPlatformFilterSig=null;
  if(state){
    renderStateUI();
    void list().catch(()=>{});
    if(current)void show(current.id).catch(()=>{});
  }
});
$('library-lang-select').onchange=async e=>{
  const next=await langApi.set(e.target.value);
  toast(t('lang.switched',{label:t('lang.'+next.pref)}));
};

chrome.storage.onChanged.addListener((changes,area)=>{
  if(area==='local'&&(changes.lastChangeAt||changes.syncState||changes.settings)){
    void refresh().catch(()=>{});
  }
});

document.addEventListener('keydown',event=>{
  if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='k'){
    event.preventDefault();
    location.hash='#library';
    $('search').focus();
    return;
  }
  if(currentPage==='library'&&(event.key==='ArrowDown'||event.key==='ArrowUp')&&!event.metaKey&&!event.ctrlKey&&!event.altKey){
    const tag=document.activeElement?.tagName;
    if(tag==='TEXTAREA'||tag==='SELECT'||document.querySelector('dialog[open]'))return;
    const cards=[...document.querySelectorAll('#conversation-list .conversation')];
    if(!cards.length)return;
    event.preventDefault();
    const idx=cards.findIndex(c=>c.dataset.id===selected);
    const nextIdx=event.key==='ArrowDown'?(idx<cards.length-1?idx+1:0):(idx>0?idx-1:cards.length-1);
    const nextCard=cards[nextIdx];
    if(nextCard){
      nextCard.scrollIntoView({block:'nearest'});
      void show(nextCard.dataset.id);
    }
  }
});

void refresh().catch(e=>{$('summary').textContent=t('library.openError',{msg:e.message});toast(e.message);});
