import {call,initTheme,themeLabels} from './ui-api.js';
const $=id=>document.getElementById(id),status=text=>{$('status').textContent=text;};
const t=(k,p)=>MemoI18n.t(k,p);
let state;

const themeApi=initTheme((pref,effective)=>{
  const btn=$('popup-theme-btn');
  if(btn){
    btn.title=t('theme.currentTitle',{label:themeLabels[pref]});
    const icon=btn.querySelector('.theme-icon');
    if(icon){
      icon.innerHTML=effective==='dark'
        ?'<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>'
        :'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41"/>';
    }
  }
});
function renderStateUI(){
  if(!state)return;
  $('conversations').textContent=state.stats.conversations;
  $('messages').textContent=state.stats.messages;
  $('auto').checked=state.settings.autoSave;
  const connected=state.settings.sync.enabled&&Boolean(state.settings.sync.token);
  $('sync-pill').textContent=t(connected?'popup.connectedTag':'popup.localTag');
  $('sync-app').textContent=t(connected?'popup.syncNow':'popup.syncConnect');
}
const langApi=MemoI18n.initLang(()=>{
  themeApi.refresh();
  renderStateUI();
});
$('popup-lang-btn').onclick=async()=>{
  const next=await langApi.cycle();
  status(t('lang.switched',{label:t('lang.'+next.locale)}));
};
$('popup-theme-btn').onclick=async()=>{
  const next=await themeApi.cycle();
  status(t('theme.switched',{label:themeLabels[next.pref]}));
};

async function refresh(){
  state=await call('state');
  renderStateUI();
}
$('library').onclick=()=>{void chrome.tabs.create({url:chrome.runtime.getURL('library.html')});};
$('capture').onclick=async()=>{
  $('capture').disabled=true;
  try{
    const r=await call('captureActive');
    if(r.error)throw new Error(r.error);
    status(r.stale?t('popup.captureStale'):r.paused?t('popup.capturePaused'):r.suppressed?t('popup.captureSuppressed'):r.busy?t('popup.captureBusy'):t('popup.captureSaved',{count:r.count||0}));
    await refresh();
  }catch(e){status(e.message);}
  finally{$('capture').disabled=false;}
};
$('auto').onchange=async()=>{
  const checked=$('auto').checked;
  try{
    await call('settings',{patch:{autoSave:checked}});
    status(t(checked?'popup.autoEnabled':'popup.autoPaused'));
  }catch(e){$('auto').checked=!checked;status(e.message);}
};
$('sync-app').onclick=async()=>{
  $('sync-app').disabled=true;
  try{
    const s=state?.settings?.sync;
    const r=!s?.enabled||!s?.token?(await call('connect')).syncState:await call('sync');
    await refresh();
    status(t('popup.syncedItems',{sent:r.sent}));
  }catch(e){status(e.message);}
  finally{$('sync-app').disabled=false;}
};
void refresh().catch(e=>status(e.message));
