import {marked} from './marked.js';
import DOMPurify from './purify.js';
import {visibleConversationText,pastedDocuments} from './display-text.js';
import {SUPPORTED_LANGS,t,applyI18n,getLocale,readLangPref,setLangPref,onLangChange,formatDate,formatTime,formatDateOnly} from './i18n.js';

const $=s=>document.querySelector(s), el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;};
let outlineObserver;
let scheduleDirty=false,schedulePending=false;
let state, selected, offset=0, query='', processId, busy=false, lastRecallResult=null, langBootstrapped=false;
const keywords=[];
const THEME_KEY='memocat-theme';
const themeLabel=pref=>t('theme.'+pref);
const localSourceMeta=new Map([
  ['codex',{id:'codex',color:'#6c83ec',icon:'/assets/codex.png'}],
  ['claude-code',{id:'claude-code',color:'#aa80e2',icon:'/assets/claude-code.png'}],
  ['grok-bot',{id:'grok-bot',color:'#111827',icon:'/assets/grok-bot.png'}],
  ['antigravity',{id:'antigravity',color:'#2563eb',icon:'/assets/antigravity.png'}]
]);
let localSourceOrder=[...localSourceMeta.keys()];
const localSourceIds=new Set([...localSourceOrder,'demo','other-local','preview']);
const browserSourceIds=['chatgpt','claude','gemini','deepseek','yuanbao','doubao','kimi','qianwen','grok'];
const browserSourceSet=new Set(browserSourceIds);
const isBrowserSource=s=>typeof s==='string'&&s.startsWith('browser-');
function syncLocalSourceMeta(defaults){
  if(!Array.isArray(defaults)||!defaults.length)return;
  const order=[];
  for(const item of defaults){
    if(!item?.id)continue;
    order.push(item.id);
    localSourceIds.add(item.id);
    localSourceMeta.set(item.id,{id:item.id,color:item.color||'#6480ea',icon:item.icon||null});
    if(item.color)colors[item.id]=item.color;
  }
  if(order.length)localSourceOrder=order;
}
const customClientNames=new Map();
const sourcePlainName=s=>{
  if(isBrowserSource(s)){
    const bid=s.slice(8);
    return browserSourceSet.has(bid)?t('browser.'+bid):bid;
  }
  if(localSourceIds.has(s))return t('source.'+s);
  if(customClientNames.has(s))return customClientNames.get(s);
  return s;
};
const interopLocation=client=>({
  codex:t('interop.location.codex'),
  'claude-code':t('interop.location.claude-code'),
  antigravity:t('interop.location.antigravity'),
  'other-local':t('interop.location.other-local')
}[client.id]||(client.builtin===false?t('interop.location.other-local'):client.location));

applyI18n();
function updateLangUI(){
  const btn=$('#lang-toggle'),label=$('#lang-toggle-label');
  if(label)label.textContent=t('topbar.langShort');
  if(btn)btn.title=t('topbar.langTitle');
  const sel=$('#settings-language');
  if(sel)sel.value=readLangPref();
}
updateLangUI();

/* Theme Management */
const darkMedia=window.matchMedia('(prefers-color-scheme: dark)');
function readThemePref(){
  try{
    const val=localStorage.getItem(THEME_KEY);
    return ['system','light','dark'].includes(val)?val:'system';
  }catch{return 'system';}
}
function applyTheme(pref){
  const valid=['system','light','dark'].includes(pref)?pref:'system';
  const effective=valid==='system'?(darkMedia.matches?'dark':'light'):valid;
  document.documentElement.dataset.theme=effective;
  document.documentElement.style.colorScheme=effective;
  const label=$('#theme-toggle-label');
  if(label)label.textContent=themeLabel(valid);
  const toggleBtn=$('#theme-toggle');
  if(toggleBtn){
    toggleBtn.title=t('topbar.themeCurrentTitle',{label:themeLabel(valid)});
    const icon=toggleBtn.querySelector('.theme-icon');
    if(icon){
      icon.innerHTML=effective==='dark'
        ?'<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>'
        :'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41"/>';
    }
  }
  const select=$('#theme-select');
  if(select&&select.value!==valid)select.value=valid;
}
function setThemePref(pref){
  try{localStorage.setItem(THEME_KEY,pref);}catch{}
  applyTheme(pref);
}
applyTheme(readThemePref());
darkMedia.addEventListener('change',()=>{if(readThemePref()==='system')applyTheme('system');});
$('#theme-toggle')?.addEventListener('click',()=>{
  const order=['system','light','dark'];
  const next=order[(order.indexOf(readThemePref())+1)%order.length];
  setThemePref(next);
  toast(t('toast.themeChanged',{label:themeLabel(next)}));
});
$('#theme-select')?.addEventListener('change',e=>{
  setThemePref(e.target.value);
  toast(t('toast.themeChanged',{label:themeLabel(e.target.value)}));
});
async function changeLanguage(pref){
  const {pref:valid}=setLangPref(pref);
  toast(t('toast.langChanged',{label:t('lang.'+valid)}));
  try{await api('settings',{language:valid});}catch{}
}
$('#lang-toggle')?.addEventListener('click',()=>{
  const next=getLocale()==='zh-CN'?'en':'zh-CN';
  void changeLanguage(next);
});
$('#settings-language')?.addEventListener('change',e=>{
  void changeLanguage(e.target.value);
});

function webIcon(){
  const w=el('span','web-source-icon');
  w.setAttribute('aria-hidden','true');w.title=t('source.webCapture');
  w.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>';
  return w;
}
function sourceLabel(source){
  const span=el('span','source-label');
  span.append(document.createTextNode(sourcePlainName(source)));
  if(isBrowserSource(source))span.append(webIcon());
  return span;
}
const optionSourceLabel=source=>isBrowserSource(source)?`${sourcePlainName(source)} 🌐`:sourcePlainName(source);
function badge(source){const cls=isBrowserSource(source)?'browser':source;const b=el('span','badge '+cls);b.append(sourceLabel(source));return b;}

let lastFilterSignature=null;
function renderSourcePills(ordered){
  const pillsHost=$('#source-pills');
  if(!pillsHost)return;
  const activeVal=$('#source-filter')?.value||'';
  const totalCount=ordered.reduce((sum,s)=>sum+(Number(s.count)||0),0);
  pillsHost.replaceChildren();
  const makePill=(val,labelNode,count)=>{
    const btn=el('button','source-pill'+(activeVal===val?' active':''));
    btn.type='button';
    btn.dataset.source=val;
    btn.append(labelNode,el('span','source-pill-count',String(count)));
    btn.onclick=()=>{
      const sel=$('#source-filter');
      if(sel)sel.value=val;
      updateSourcePillActive();
      offset=0;
      void loadList().catch(e=>toast(e.message));
    };
    return btn;
  };
  pillsHost.append(makePill('',document.createTextNode(t('workspace.allPill')),totalCount));
  for(const s of ordered){
    pillsHost.append(makePill(s.source,sourceLabel(s.source),s.count));
  }
}
function updateSourcePillActive(){
  const activeVal=$('#source-filter')?.value||'';
  for(const btn of document.querySelectorAll('#source-pills .source-pill')){
    btn.classList.toggle('active',(btn.dataset.source||'')===activeVal);
  }
}
function syncSourceFilters(activeSources=[]){
  const canonicalOrder=[...localSourceOrder,'demo',...browserSourceIds.map(k=>'browser-'+k)];
  const positive=(Array.isArray(activeSources)?activeSources:[]).filter(s=>s&&s.count>0&&s.source);
  const rank=src=>{const i=canonicalOrder.indexOf(src);return i>=0?i:canonicalOrder.length;};
  const ordered=[...positive].sort((a,b)=>rank(a.source)-rank(b.source)||String(a.source).localeCompare(String(b.source)));
  const signature=ordered.map(s=>`${s.source}:${s.count}`).join(',');
  if(signature===lastFilterSignature)return;
  lastFilterSignature=signature;
  let reloadList=false;
  for(const selectId of ['source-filter','recall-source']){
    const select=document.getElementById(selectId);if(!select)continue;
    const prev=select.value;
    select.replaceChildren();
    const allOpt=document.createElement('option');allOpt.value='';allOpt.textContent=t('workspace.allSources');select.append(allOpt);
    for(const s of ordered){
      const opt=document.createElement('option');opt.value=s.source;opt.textContent=optionSourceLabel(s.source);select.append(opt);
    }
    if(prev&&ordered.some(s=>s.source===prev))select.value=prev;
    else if(prev){select.value='';if(selectId==='source-filter')reloadList=true;}
  }
  renderSourcePills(ordered);
  if(reloadList){offset=0;void loadList().catch(e=>toast(e.message));}
}

const date=value=>value?formatDate(value):t('workspace.unknownTime');
function toast(msg){$('#toast').textContent=msg;$('#toast').hidden=false;clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('#toast').hidden=true,5000);}
async function api(path,data,method){
  const init=method==='DELETE'?{method:'DELETE'}:data===undefined?{}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)};
  const res=await fetch('/api/'+path,init);
  const r=await res.json();
  if(!res.ok)throw new Error(r.error||t('toast.requestFailed'));
  return r;
}

let currentPage='workspace';
let historyPeriod=7,historyEnd='',historyDay='',historyOffset=0,historyRequest=0;

function normalizePage(page){
  if(['workspace','library','home',''].includes(page))return 'workspace';
  if(['recall','activity','history-interop'].includes(page))return 'recall';
  if(['pipeline','connections'].includes(page))return 'pipeline';
  if(['stats','history','history-backup','history-storage','system'].includes(page))return 'stats';
  if(['settings','preferences'].includes(page))return 'settings';
  return 'workspace';
}
function pageFromHash(){
  const raw=(location.hash||'').replace(/^#/,'');
  return normalizePage(raw);
}
function go(page,fromHistory=false){
  const target=normalizePage(page);
  currentPage=target;
  document.body.dataset.page=target;
  $('#workspace-title').textContent=t('pageTitle.'+target);
  document.body.classList.toggle('show-outline',target==='workspace');
  window.scrollTo(0,0);
  for(const p of document.querySelectorAll('.page'))p.hidden=p.id!==target;
  for(const n of document.querySelectorAll('.app-header [data-page]')){
    const active=n.dataset.page===target;
    n.classList.toggle('active',active);
    n.setAttribute('aria-current',active?'page':'false');
  }
  const hash='#'+target;
  if(!fromHistory&&location.hash!==hash)history.pushState({page:target},'',hash);
  if(target==='recall')void loadActivity().catch(e=>toast(e.message));
  if(target==='stats')void loadHistory().catch(e=>toast(e.message));
  if(target==='settings')void openSettings();
  if(target==='pipeline'){
    void sourceCards();
    void loadInterop();
  }
}
window.addEventListener('popstate',()=>go(pageFromHash(),true));
for(const n of document.querySelectorAll('[data-page],[data-go]'))n.onclick=()=>go(n.dataset.page||n.dataset.go);

const jumpToSearch=()=>{go('workspace');$('#search').focus();};
if($('#topbar-search'))$('#topbar-search').onclick=jumpToSearch;
document.addEventListener('keydown',e=>{
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){
    e.preventDefault();
    jumpToSearch();
    return;
  }
  if(currentPage==='workspace'&&(e.key==='ArrowDown'||e.key==='ArrowUp')&&!e.metaKey&&!e.ctrlKey&&!e.altKey){
    const tag=document.activeElement?.tagName;
    if(tag==='TEXTAREA'||tag==='SELECT'||document.querySelector('dialog[open]'))return;
    const cards=[...document.querySelectorAll('#conversation-list .conversation')];
    if(!cards.length)return;
    e.preventDefault();
    const idx=cards.findIndex(c=>c.dataset.id===selected);
    const nextIdx=e.key==='ArrowDown'
      ?(idx<cards.length-1?idx+1:0)
      :(idx>0?idx-1:cards.length-1);
    const nextCard=cards[nextIdx];
    if(nextCard){
      nextCard.scrollIntoView({block:'nearest'});
      void showConversation(nextCard.dataset.id,nextCard);
    }
  }
});

const colors={
  ...Object.fromEntries([...localSourceMeta.entries()].map(([id,m])=>[id,m.color])),
  demo:'#48b2a3',
  'browser-chatgpt':'#10a37f',
  'browser-claude':'#d97757',
  'browser-gemini':'#4285f4',
  'browser-deepseek':'#4d6bfe',
  'browser-yuanbao':'#00a4ff',
  'browser-doubao':'#3b82f6',
  'browser-kimi':'#1f2937',
  'browser-qianwen':'#6366f1',
  'browser-grok':'#111827'
};
function aiLogo(source){
  const logo=el('span','ai-logo '+(source==='claude-code'?'claude':source));
  logo.setAttribute('aria-hidden','true');
  const meta=localSourceMeta.get(source);
  if(meta?.icon){
    logo.classList.add('product-logo');
    const img=el('img');img.src=meta.icon;img.alt='';logo.append(img);
  }else if(meta){
    logo.classList.add('monogram-logo');
    const initials=sourcePlainName(source).replace(/[^A-Za-z0-9\u4e00-\u9fa5]/g,'').slice(0,2).toUpperCase()||'AI';
    const glyph=el('span','ai-monogram',initials);
    glyph.style.setProperty('--monogram-color',meta.color||'#6480ea');
    logo.append(glyph);
  }else if(typeof source==='string'&&source.startsWith('browser-')&&browserSourceSet.has(source.slice(8))){
    logo.classList.add('platform-logo');
    const img=el('img');img.src='/assets/platforms/'+source.slice(8)+'.png';img.alt='';logo.append(img);
  }else{
    logo.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 3v-3a2 2 0 0 1-2-2V6a2 2 0 0 1 3-2Z"/><path d="M7 9h10M7 13h6"/></svg>';
  }
  return logo;
}

/* Pipeline: Ingestion Sources */
const sourceViews=new Map();let sourcePolling=false;
async function patchSource(id,patch){const view=sourceViews.get(id);view.pending=true;view.toggle.disabled=true;view.save.disabled=true;try{return await api('sources/'+id,patch);}finally{view.pending=false;view.toggle.disabled=false;view.save.disabled=false;}}
function buildSourceView(def){
  const displayName=()=>sourcePlainName(def.id);
  const article=el('div','backup-source'),row=el('div','backup-row'),expand=el('button','backup-expand'),copy=el('span','backup-copy'),name=el('strong','',displayName()),subtitle=el('small');
  const panel=el('div','backup-source-panel');panel.id='source-panel-'+def.id;panel.hidden=true;
  expand.type='button';
  expand.setAttribute('aria-expanded','false');expand.setAttribute('aria-controls',panel.id);copy.append(name,subtitle);expand.append(aiLogo(def.id),copy);
  const toggle=el('input','backup-switch');toggle.type='checkbox';toggle.setAttribute('role','switch');toggle.setAttribute('aria-label',t('pipeline.localBackupAria',{name:displayName()}));
  row.append(expand,toggle);

  const footer=el('div','backup-card-footer'),summary=el('span','source-config-stats'),footerActions=el('div','backup-card-actions');
  const sync=el('button','secondary',t('pipeline.syncNow'));sync.type='button';
  const configBtn=el('button','secondary',t('pipeline.dirConfig'));configBtn.type='button';
  footerActions.append(sync,configBtn);
  footer.append(summary,footerActions);

  article.append(row,footer,panel);
  const form=el('form','source-config-form'),label=el('label','',t('pipeline.sourceDirLabel',{name:displayName()})),path=el('input','source-input');path.id='path-'+def.id;path.required=true;label.htmlFor=path.id;path.setAttribute('autocomplete','off');path.placeholder=def.path;
  const actions=el('div','source-actions'),pick=el('button','secondary',t('pipeline.pickFolder')),save=el('button','primary',t('pipeline.saveConfig')),reset=el('button','secondary',t('pipeline.resetDefault'));pick.type='button';pick.hidden=true;save.type='submit';reset.type='button';actions.append(pick,save,reset);
  const note=el('p','source-config-note',t('pipeline.dirNote')),status=el('p','source-config-status'),errors=el('details','source-errors');errors.append(el('summary','',t('pipeline.viewIssues')));const issues=el('div');errors.append(issues);errors.hidden=true;
  form.append(label,path,actions,note);panel.append(form,status,errors);

  const view={article,expand,configBtn,panel,toggle,path,pick,save,sync,subtitle,summary,status,errors,issues,def,pending:false,dirty:false};sourceViews.set(def.id,view);
  const togglePanel=()=>{panel.hidden=!panel.hidden;expand.setAttribute('aria-expanded',String(!panel.hidden));configBtn.textContent=panel.hidden?t('pipeline.dirConfig'):t('pipeline.dirCollapse');};
  expand.onclick=togglePanel;
  configBtn.onclick=togglePanel;
  path.oninput=()=>{view.dirty=true;};
  pick.onclick=async()=>{
    if(view.pending)return;
    view.pending=true;pick.disabled=true;save.disabled=true;toggle.disabled=true;
    try{
      const res=await api('sources/'+def.id+'/pick',{});
      if(res.canceled)return;
      view.dirty=false;
      if(res.source?.path)path.value=res.source.path;
      toast(displayName()+t(res.source?.authorized?'pipeline.dirAuthorized':'pipeline.dirSelected'));
      await sourceCards();
    }catch(e){toast(e.message);}
    finally{view.pending=false;pick.disabled=false;save.disabled=false;toggle.disabled=false;}
  };
  reset.onclick=()=>{path.value=def.path;view.dirty=true;toast(t('pipeline.defaultDirFilled'));};
  form.onsubmit=async event=>{event.preventDefault();if(view.pending)return;try{const directory=path.value.trim();if(!directory.startsWith('/')){toast(t('pipeline.absPathRequired'));path.focus();return;}await patchSource(def.id,{path:directory});view.dirty=false;toast(t('pipeline.configSaved',{name:displayName()}));await sourceCards();}catch(e){toast(e.message);}};
  toggle.onchange=async()=>{const enabled=toggle.checked;try{await patchSource(def.id,{enabled});toast(t(enabled?'pipeline.backupEnabled':'pipeline.backupDisabled',{name:displayName()}));await refreshState();if(enabled&&!state.sync.running){await api('sources/'+def.id+'/sync',{});await refreshState();}}catch(e){toggle.checked=!enabled;toast(e.message);}};
  sync.onclick=async()=>{try{await api('sources/'+def.id+'/sync',{});toast(t('pipeline.syncingSource',{name:displayName()}));await refreshState();}catch(e){toast(e.message);}};
  return view;
}
async function sourceCards(){if(sourcePolling)return;sourcePolling=true;try{
  const result=await api('source-status'),root=$('#connection-list');
  if(!root.querySelector('.detected-sources')){const found=el('div','detected-sources'),missing=el('details','undetected-sources'),summary=el('summary');summary.textContent=t('pipeline.undetected');missing.append(summary,el('div','undetected-items'));root.append(found,missing);}
  let missingCount=0;
  for(const def of [...state.defaults].sort((a,b)=>a.id==='codex'?-1:b.id==='codex'?1:0)){const info=result.items.find(s=>s.id===def.id);if(!info)continue;const view=sourceViews.get(def.id)||buildSourceView(def),group=root.querySelector(info.detected||info.enabled?'.detected-sources':'.undetected-items');if(view.article.parentElement!==group){group.append(view.article);if(!view.panel.hidden){const parent=group.closest('details');if(parent)parent.open=true;}}
  if(!info.detected&&!info.enabled)missingCount++;
  view.info=info;view.pick.hidden=!result.canPickDirectory;if(!view.pending){view.toggle.checked=info.enabled;view.toggle.disabled=false;view.save.disabled=false;view.pick.disabled=false;}
  if(!view.dirty&&document.activeElement!==view.path)view.path.value=info.path;
  view.subtitle.textContent=!info.detected?t('pipeline.notFoundDir'):!info.enabled?t('pipeline.captureOff'):info.todayMessages?t('pipeline.todayAdded',{msgs:info.todayMessages,convs:info.todayConversations}):t('pipeline.todayNone');
  view.summary.textContent=t('pipeline.sourceSummary',{convs:info.conversations,msgs:info.messages});
  view.status.textContent=(info.enabled?t('pipeline.statusEnabled'):t('pipeline.statusDisabled'))+(info.authorized?t('pipeline.statusAuthorized'):'')+(info.lastRun?t('pipeline.statusLastRun',{time:date(info.lastRun)}):t('pipeline.statusNeverRun'));
  view.sync.disabled=!info.enabled||result.running||view.pending;view.errors.hidden=!info.issues.length;
  const signature=JSON.stringify(info.issues);if(view.issueSignature!==signature){view.issueSignature=signature;view.issues.replaceChildren();for(const issue of info.issues)view.issues.append(el('p','',`${issue.path||''} ${issue.error}`));}
  }
  root.querySelector('.undetected-sources').hidden=!missingCount;root.querySelector('.undetected-sources>summary').textContent=t('pipeline.undetectedCount',{count:missingCount});
  }catch(e){if(!sourceViews.size)$('#connection-list').textContent=t('pipeline.sourceError',{msg:e.message});}finally{sourcePolling=false;}}

/* Pipeline: Interop MCP Clients */
const interopViews=new Map();let interopLoading=false;
async function copyInterop(text,label){try{await navigator.clipboard.writeText(text);toast(t('pipeline.interopCopied',{label}));}catch{toast(t('pipeline.copyFailedManual'));}}
function makeInteropView(client){
  const clientName=()=>view.client.builtin===false?view.client.name:(sourcePlainName(view.client.id)||view.client.name);
  const article=el('div','interop-client'),row=el('div','interop-client-row'),expand=el('button','interop-client-expand'),copy=el('span','interop-client-copy'),titleEl=el('strong','',client.builtin===false?client.name:(sourcePlainName(client.id)||client.name)),subtitle=el('small'),arrow=el('span','interop-chevron','⌄');copy.append(titleEl,subtitle);expand.append(aiLogo(client.id),copy,arrow);expand.setAttribute('aria-expanded','false');
  const toggle=el('input','backup-switch');toggle.type='checkbox';toggle.setAttribute('role','switch');toggle.setAttribute('aria-label',t('pipeline.interopAria',{name:titleEl.textContent}));
  const panel=el('div','interop-client-panel');panel.id='interop-'+client.id;panel.hidden=true;expand.setAttribute('aria-controls',panel.id);row.append(expand,toggle);article.append(row,panel);
  const addressLabel=el('label','',t('pipeline.mcpAddrLabel',{name:titleEl.textContent})),address=el('input','source-input');address.readOnly=true;address.id='interop-url-'+client.id;addressLabel.htmlFor=address.id;const location=el('p','interop-location'),code=el('pre','interop-code'),actions=el('div','source-actions'),copyConfig=el('button','primary',client.kind==='command'?t('pipeline.copyCommand'):t('pipeline.copyConfig')),copyUrl=el('button','secondary',t('pipeline.copyUrl')),test=el('button','secondary',t('pipeline.testHandshake')),testStatus=el('p','interop-test-status');testStatus.setAttribute('role','status');actions.append(copyConfig,copyUrl,test);
  let delBtn=null;
  if(client.builtin===false){
    delBtn=el('button','secondary danger-btn',t('pipeline.deleteClient'));delBtn.type='button';
    actions.append(delBtn);
  }
  const scope=el('form','interop-scope'),heading=el('h3','',t('pipeline.scopeHeading')),allLabel=el('label','scope-all'),all=el('input');all.type='checkbox';all.setAttribute('aria-label',t('pipeline.scopeAllAria',{name:titleEl.textContent}));allLabel.append(all,document.createTextNode(t('pipeline.scopeAllLabel')));const choices=el('fieldset','interop-scope-choices'),legend=el('legend','',t('pipeline.scopeLegend'));choices.append(legend);const inputs=[];
  for(const id of [...localSourceOrder,...browserSourceIds.map(k=>'browser-'+k)]){const label=el('label'),input=el('input');input.type='checkbox';input.value=id;input.setAttribute('aria-label',t('pipeline.scopeItemAria',{client:titleEl.textContent,source:sourcePlainName(id)}));label.append(input,sourceLabel(id));choices.append(label);inputs.push(input);}
  const save=el('button','secondary',t('pipeline.saveScope'));save.type='submit';const help=el('p','interop-scope-help',t('pipeline.scopeHelp')),usage=el('p','interop-usage');scope.append(heading,allLabel,choices,save,help);panel.append(addressLabel,address,location,code,actions,testStatus,scope,usage);
  const view={article,expand,panel,toggle,titleEl,address,location,code,copyConfig,copyUrl,test,testStatus,delBtn,all,inputs,save,subtitle,usage,dirty:false,pending:false,client};interopViews.set(client.id,view);
  expand.onclick=()=>{panel.hidden=!panel.hidden;expand.setAttribute('aria-expanded',String(!panel.hidden));};
  copyConfig.onclick=()=>copyInterop(view.client.config,t('pipeline.configLabel',{name:clientName()}));copyUrl.onclick=()=>copyInterop(view.client.url,t('pipeline.urlLabel',{name:clientName()}));
  all.onchange=()=>{view.dirty=true;for(const input of inputs){input.disabled=all.checked;if(all.checked)input.checked=true;}};for(const input of inputs)input.onchange=()=>{view.dirty=true;};
  async function patch(data){view.pending=true;toggle.disabled=true;save.disabled=true;if(delBtn)delBtn.disabled=true;try{return await api('interop/'+client.id,data);}finally{view.pending=false;toggle.disabled=false;save.disabled=false;if(delBtn)delBtn.disabled=false;}}
  toggle.onchange=async()=>{const enabled=toggle.checked;try{await patch({enabled});testStatus.textContent='';toast(t(enabled?'pipeline.interopEnabledToast':'pipeline.interopDisabledToast',{name:clientName()}));await loadInterop();}catch(e){toggle.checked=!enabled;toast(e.message);}};
  scope.onsubmit=async event=>{event.preventDefault();if(view.pending)return;try{await patch({sources:all.checked?null:inputs.filter(i=>i.checked).map(i=>i.value)});view.dirty=false;toast(t('pipeline.scopeSavedToast',{name:clientName()}));await loadInterop();}catch(e){toast(e.message);}};
  test.onclick=async()=>{test.disabled=true;testStatus.textContent=t('pipeline.handshakeTesting');try{const response=await fetch(view.client.url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:'test-'+Date.now(),method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'memocat-check',version:'0.6.0'}}})});const rpc=await response.json();if(!response.ok||rpc.error||!rpc.result?.serverInfo)throw new Error(rpc.error?.message||t('pipeline.handshakeFailed'));testStatus.textContent=t('pipeline.handshakeOk',{name:rpc.result.serverInfo.name,version:rpc.result.serverInfo.version});}catch(e){testStatus.textContent=e.message;}finally{test.disabled=!view.client.enabled;}};
  if(delBtn){
    delBtn.onclick=async()=>{
      if(view.pending)return;
      view.pending=true;delBtn.disabled=true;toggle.disabled=true;save.disabled=true;
      try{
        await api('interop/'+client.id,undefined,'DELETE');
        interopViews.delete(client.id);
        article.remove();
        toast(t('pipeline.clientDeleted',{name:clientName()}));
        await loadInterop();
      }catch(e){toast(e.message);view.pending=false;delBtn.disabled=false;toggle.disabled=false;save.disabled=false;}
    };
  }
  return view;
}
async function loadInterop(){if(interopLoading)return;interopLoading=true;try{const result=await api('interop');const root=$('#interop-clients');const seenIds=new Set();customClientNames.clear();for(const client of result.clients){seenIds.add(client.id);if(client.builtin===false)customClientNames.set(client.id,client.name);const view=interopViews.get(client.id)||makeInteropView(client);if(!view.article.parentElement)root.append(view.article);view.client=client;view.titleEl.textContent=client.builtin===false?client.name:(sourcePlainName(client.id)||client.name);const scopeText=client.sources===null?t('pipeline.interopSubAll'):client.sources.length?client.sources.map(id=>sourcePlainName(id)).join(t('pipeline.interopListSep')):t('pipeline.interopSubNone');view.subtitle.textContent=client.enabled?t('pipeline.interopSubEnabled',{scope:scopeText}):t('pipeline.interopSubDisabled');view.address.value=client.url;view.location.textContent=interopLocation(client);view.code.textContent=client.config;if(!view.pending){view.toggle.checked=client.enabled;view.toggle.disabled=false;view.test.disabled=!client.enabled;view.save.disabled=false;if(view.delBtn)view.delBtn.disabled=false;}if(!view.dirty){view.all.checked=client.sources===null;for(const input of view.inputs){input.checked=client.sources===null||client.sources.includes(input.value);input.disabled=view.all.checked;}}view.usage.textContent=t('pipeline.interopUsage',{count:client.recalls,last:client.lastRequest?t('pipeline.interopLastReq',{time:date(client.lastRequest)}):t('pipeline.interopNoReq')});}for(const [id,view] of [...interopViews.entries()]){if(!seenIds.has(id)){view.article.remove();interopViews.delete(id);}}}catch(e){if(!interopViews.size)$('#interop-clients').textContent=t('pipeline.interopLoadError',{msg:e.message});}finally{interopLoading=false;}}
const interopCreateForm=$('#interop-create-form'),interopCreateName=$('#interop-create-name'),interopCreateId=$('#interop-create-id');
if(interopCreateForm&&interopCreateName&&interopCreateId){
  let idEdited=false;
  const toSlug=s=>String(s||'').trim().toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,48);
  interopCreateId.addEventListener('input',()=>{idEdited=interopCreateId.value.trim().length>0;});
  interopCreateName.addEventListener('input',()=>{if(!idEdited)interopCreateId.value=toSlug(interopCreateName.value);});
  interopCreateForm.addEventListener('submit',async event=>{
    event.preventDefault();
    const name=interopCreateName.value.trim(),id=interopCreateId.value.trim().toLowerCase();
    const btn=$('#interop-create-submit');
    if(!name){interopCreateName.focus();return;}
    btn.disabled=true;
    try{
      const res=await api('interop',id?{name,id}:{name});
      interopCreateName.value='';interopCreateId.value='';idEdited=false;
      toast(t('pipeline.clientCreated',{name:res.client.name}));
      await loadInterop();
      const createdView=interopViews.get(res.client.id);
      if(createdView){
        createdView.panel.hidden=false;
        createdView.expand.setAttribute('aria-expanded','true');
      }
    }catch(e){toast(e.message);}
    finally{btn.disabled=false;}
  });
}

/* Global State & Metrics */
async function updateTopbarMetrics(){
  try{
    const d=await api('dashboard');
    $('#today-messages').textContent=d.today.toLocaleString();
  }catch{}
}
function syncPortLabel(){
  const portMatch=/^https?:\/\/([^/]+)/.exec(state?.mcp||'');
  const hostText=portMatch?portMatch[1]:'3792';
  if($('#workspace-port-label'))$('#workspace-port-label').textContent=portMatch?hostText:t('topbar.portPrefix')+hostText;
}
function syncStatusLabel(){
  if(!state)return;
  $('#sync-label').textContent=state.sync.running?t('sidebar.syncRunning'):state.sync.lastRun?t('sidebar.syncUpdated',{time:date(state.sync.lastRun)}):t('sidebar.syncNever');
}
async function refreshState(){
  state=await api('state');
  syncLocalSourceMeta(state.defaults);
  if(!langBootstrapped){
    langBootstrapped=true;
    if(state.language&&SUPPORTED_LANGS.includes(state.language)&&state.language!==readLangPref()){
      setLangPref(state.language);
    }
  }
  showSchedule(state.schedule);
  syncSourceFilters(state.activeSources||[]);
  for(const [key,value] of Object.entries(state.stats)){
    const node=$('#stat-'+key);
    if(node)node.textContent=value.toLocaleString();
  }
  const navCount=$('#nav-conversations-count');
  if(navCount){const count=Number(state.stats?.conversations)||0;navCount.textContent=String(count);navCount.hidden=!count;}
  const navRecalls=$('#nav-recalls-count');
  if(navRecalls){const count=Number(state.stats?.recalls)||0;navRecalls.textContent=String(count);navRecalls.hidden=!count;}
  syncStatusLabel();
  $('#sync').disabled=state.sync.running;
  syncPortLabel();
  await updateTopbarMetrics();
  await sourceCards();
  await loadInterop();
}

/* Workspace: List & Structured Turn Reader */
async function loadList(append=false){
  const data=await api(`conversations?q=${encodeURIComponent(query)}&source=${$('#source-filter').value}&offset=${offset}`);
  const list=$('#conversation-list');if(!append)list.replaceChildren();
  $('#result-count').textContent=t('workspace.resultCount',{count:data.total});
  $('#more').hidden=offset+data.items.length>=data.total;
  if(!data.items.length&&!append)list.append(el('p','history-empty',t('workspace.noMatches')));
  let previousDay='';
  for(const c of data.items){
    const day=c.updated?recordDay(c.updated):t('workspace.unknownDate');
    if(day!==previousDay){list.append(el('div','date-group',day));previousDay=day;}
    const b=el('button','conversation'+(selected===c.id?' selected':''));b.dataset.id=c.id;
    const copy=el('div','conv-copy'),top=el('div','conv-top');
    top.append(el('h3','',visibleConversationText(c.title)||t('workspace.untitled')),el('time','',c.updated?formatTime(c.updated):''));
    const previewText=visibleConversationText(c.preview||'').replace(/\s+/g,' ').trim();
    const preview=el('p','conv-preview',previewText||t('workspace.noPreview'));
    const meta=el('div','conv-meta');
    const sourceTag=el('span','conv-source-tag'+(isBrowserSource(c.source)?'':' local'));sourceTag.append(sourceLabel(c.source));
    meta.append(sourceTag);
    copy.append(top,preview,meta);
    b.append(aiLogo(c.source),copy);
    b.onclick=()=>showConversation(c.id,b);
    list.append(b);
  }
  highlightMatches(list);
  if(query.trim()&&data.items.length){await showConversation(data.items[0].id,list.querySelector('.conversation'));}
  else if(!selected&&data.items.length){const first=list.querySelector('.conversation');await showConversation(data.items[0].id,first);}
}

function prepareDisplayTurns(c){
  const isLocal=!isBrowserSource(c.meta?.channelId);
  const turns=[];
  for(const [recordIndex,r] of (c.records||[]).entries()){
    const documents=pastedDocuments(r.text);
    let visibleText=visibleConversationText(documents.text);
    for(const image of r.images||[])for(const marker of image.markers||[])visibleText=visibleText.replaceAll(marker,'');
    if(r.images?.length)visibleText=visibleText.replace(/<\/image\s*>/g,'').trim();
    const files=documents.files.map((file,fileIndex)=>({file,recordIndex,fileIndex}));
    const images=r.images||[];
    if(!visibleText&&!images.length&&!files.length)continue;

    const last=turns.at(-1);
    if(isLocal&&r.role==='assistant'&&last?.role==='assistant'){
      if(visibleText)last.texts.push(visibleText);
      last.files.push(...files);
      last.images.push(...images);
      if(r.ts)last.ts=r.ts;
      last.parts++;
    }else{
      turns.push({role:r.role,texts:visibleText?[visibleText]:[],files,images,ts:r.ts,parts:1});
    }
  }
  return turns.map(t=>({...t,visibleText:t.texts.join('\n\n')}));
}
function formatConversationMarkdown(c){
  const title=visibleConversationText(c.meta.title)||t('workspace.untitled');
  const body=prepareDisplayTurns(c).map(turn=>`## ${turn.role==='user'?t('workspace.roleUser'):t('workspace.roleAi')}\n\n${turn.visibleText||t('workspace.attachmentPlaceholder')}`).join('\n\n---\n\n');
  return `# ${title}\n\n${t('workspace.mdSource')}${sourcePlainName(c.meta.channelId)}${isBrowserSource(c.meta.channelId)?' (Web)':''}\n${t('workspace.mdPath')}${c.meta.sourcePath}\n\n${body}\n`;
}
function formatPromptContext(c){
  const title=visibleConversationText(c.meta.title)||t('workspace.untitled');
  let qIndex=0;
  const turns=prepareDisplayTurns(c).map(turn=>{
    if(!turn.visibleText)return '';
    const label=turn.role==='user'?`[${t('workspace.roleUserNum',{num:++qIndex})}]`:`[${t('workspace.roleAi')}]`;
    return `${label}\n${turn.visibleText}`;
  }).filter(Boolean).join('\n\n');
  return `${t('workspace.promptHeader',{source:sourcePlainName(c.meta.channelId),time:date(c.meta.lastActiveAt)})}\n\n<conversation_context title="${title}" source="${c.meta.channelId}" path="${c.meta.sourcePath}">\n${turns}\n</conversation_context>\n\n${t('workspace.promptFooter')}`;
}
function downloadFile(content,name,type='text/markdown'){
  const url=URL.createObjectURL(new Blob([content],{type})),a=document.createElement('a');
  a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
}

async function showConversation(id,button){
  try{
    const c=await api('conversations/'+id);
    selected=id;
    for(const b of document.querySelectorAll('.conversation'))b.classList.remove('selected');
    (button||document.querySelector(`.conversation[data-id="${id}"]`))?.classList.add('selected');
    const pane=$('#conversation-detail');
    const header=el('header','detail-header');
    const untitled=t('workspace.untitled');
    const title=visibleConversationText(c.meta.title)||c.records.map(r=>visibleConversationText(r.text)).find(Boolean)?.slice(0,80)||untitled;
    const metaRow=el('div','detail-meta-row');
    const sourceInfo=el('div','source-path');
    sourceInfo.append(sourceLabel(c.meta.channelId),document.createTextNode(` · ${t('workspace.detailMeta',{count:c.records.length,date:date(c.meta.lastActiveAt)})}\n${c.meta.sourcePath}`));

    const actions=el('div','detail-actions');
    const promptBtn=el('button','primary',t('workspace.copyPrompt'));promptBtn.id='copy-prompt-btn';promptBtn.type='button';
    promptBtn.onclick=async()=>{try{await navigator.clipboard.writeText(formatPromptContext(c));toast(t('toast.copiedPrompt'));}catch{toast(t('toast.clipboardError'));}};
    const copyBtn=el('button','secondary',t('workspace.copyChat'));copyBtn.type='button';
    copyBtn.onclick=async()=>{try{await navigator.clipboard.writeText(formatConversationMarkdown(c));toast(t('toast.copiedMd'));}catch{toast(t('toast.clipboardError'));}};
    const exportBtn=el('button','secondary',t('workspace.exportMd'));exportBtn.type='button';
    exportBtn.onclick=()=>{const safe=title.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,80)||'conversation';downloadFile(formatConversationMarkdown(c),safe+'.md');toast(t('toast.exportedMd'));};
    const recallBtn=el('button','secondary',t('workspace.testRecall'));recallBtn.type='button';
    recallBtn.onclick=()=>{
      const seed=title===untitled?(c.records.find(r=>r.role==='user')?.text||'').slice(0,120):title;
      $('#query').value=seed;
      go('recall');
      $('#query').focus();
      toast(t('toast.recallSeeded'));
    };
    actions.append(promptBtn,copyBtn,exportBtn,recallBtn);
    if(typeof c.meta.sourcePath==='string'&&c.meta.sourcePath.startsWith('https://')){
      const openBtn=el('a','secondary',t('workspace.openOriginal'));
      openBtn.href=c.meta.sourcePath;openBtn.target='_blank';openBtn.rel='noopener noreferrer';
      actions.append(openBtn);
    }
    metaRow.append(sourceInfo,actions);
    header.append(badge(c.meta.channelId),el('h2','',title),metaRow);

    const turns=el('div','detail-turns');
    let questionNum=0;
    for(const turn of prepareDisplayTurns(c)){
      const msg=el('section','message '+turn.role);
      msg.setAttribute('aria-label',turn.role==='user'?t('workspace.roleUserAria'):t('workspace.roleAi'));
      const avatar=el('span','message-avatar',turn.role==='user'?t('workspace.avatarUser'):t('workspace.avatarAi'));
      avatar.setAttribute('aria-hidden','true');
      const bubble=el('div','message-bubble');
      const head=el('div','message-head'),headLeft=el('div','message-head-left');
      const roleLabel=turn.role==='user'?t('workspace.roleUserNum',{num:++questionNum}):(turn.parts>1?t('workspace.roleAiMerged',{count:turn.parts}):t('workspace.roleAi'));
      headLeft.append(el('span','message-role-badge',roleLabel),el('time','message-time',date(turn.ts)));
      const msgCopy=el('button','msg-copy-btn',t('workspace.copyMsg'));msgCopy.type='button';
      msgCopy.onclick=async()=>{try{await navigator.clipboard.writeText(turn.visibleText||t('workspace.attachmentOnly'));toast(t('toast.copiedMsg'));}catch{toast(t('toast.clipboardError'));}};
      head.append(headLeft,msgCopy);

      const body=el('div','message-body');
      if(turn.visibleText)body.append(renderText(turn.visibleText));
      for(const {file,recordIndex,fileIndex} of turn.files){
        const link=el('a','document-attachment','📄 '+file.name);
        link.href=`/api/documents/${id}/${recordIndex}/${fileIndex}`;
        link.download=file.name;link.title=file.path;
        link.append(el('small','',file.label));
        body.append(link);
      }
      for(const image of turn.images)body.append(renderMessageImage(image));
      bubble.append(head,body);
      msg.append(avatar,bubble);
      turns.append(msg);
    }

    pane.replaceChildren(badge(c.meta.channelId),header,turns);
    pane.scrollTop=0;
    highlightMatches(pane);
    buildOutline(pane);
  }catch(e){toast(e.message);}
}

let searchTimer;
const syncSearchClear=()=>{if($('#search-clear'))$('#search-clear').hidden=!$('#search').value;};
$('#search').oninput=()=>{
  syncSearchClear();
  clearTimeout(searchTimer);
  searchTimer=setTimeout(()=>{query=$('#search').value;offset=0;highlightMatches($('#conversation-detail'));loadList().catch(e=>toast(e.message));},180);
};
$('#search-clear')?.addEventListener('click',()=>{
  $('#search').value='';
  syncSearchClear();
  query='';offset=0;
  highlightMatches($('#conversation-detail'));
  void loadList().catch(e=>toast(e.message));
  $('#search').focus();
});
$('#source-filter').onchange=()=>{
  updateSourcePillActive();
  offset=0;
  void loadList().catch(e=>toast(e.message));
};
$('#more').onclick=()=>{offset+=200;void loadList(true).catch(e=>toast(e.message));};
$('#sync').onclick=async()=>{try{await api('sync',{});await refreshState();toast(t('toast.syncStarted'));}catch(e){toast(e.message);}};

/* Recall & Audit */
function syncKeywordChips(){
  const host=$('#keyword-chips');
  if(!host)return;
  host.replaceChildren();
  keywords.forEach((kw,idx)=>{
    const chip=el('span','keyword-chip');
    chip.append(document.createTextNode(kw));
    const del=el('button','','×');
    del.type='button';
    del.setAttribute('aria-label',t('recall.removeKeywordAria',{kw}));
    del.onclick=()=>{keywords.splice(idx,1);syncKeywordChips();};
    chip.append(del);
    host.append(chip);
  });
  $('#alternatives').value=keywords.join('\n');
}
function addKeywordFromInput(){
  const input=$('#keyword-input');
  if(!input)return;
  const parts=input.value.split(/[\n,，]+/).map(s=>s.trim()).filter(Boolean);
  for(const p of parts){
    if(keywords.includes(p))continue;
    if(keywords.length>=8){toast(t('recall.maxKeywords'));break;}
    keywords.push(p);
  }
  input.value='';
  syncKeywordChips();
}
$('#keyword-add')?.addEventListener('click',addKeywordFromInput);
$('#keyword-input')?.addEventListener('keydown',e=>{
  if(e.key==='Enter'){e.preventDefault();addKeywordFromInput();}
});
for(const btn of document.querySelectorAll('[data-recall-range]')){
  btn.onclick=()=>{
    const range=btn.dataset.recallRange;
    for(const b of document.querySelectorAll('[data-recall-range]'))b.classList.toggle('active',b===btn);
    if(range==='all'){
      $('#from').value='';$('#to').value='';
    }else{
      const days=Number(range),end=new Date(),start=new Date();
      start.setDate(end.getDate()-days);
      const fmt=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
      $('#from').value=fmt(start);
      $('#to').value=fmt(end);
    }
  };
}
for(const id of ['from','to']){
  $('#'+id)?.addEventListener('change',()=>{
    for(const b of document.querySelectorAll('[data-recall-range]'))b.classList.remove('active');
  });
}

async function openConversationByMeta(meta){
  try{
    const title=visibleConversationText(meta.title||'');
    let match=null;
    if(title){
      const searched=await api(`conversations?source=${encodeURIComponent(meta.channelId||'')}&q=${encodeURIComponent(title)}&offset=0`);
      match=searched.items.find(i=>i.thread===meta.threadId)||searched.items[0];
    }
    if(!match){
      const listed=await api(`conversations?source=${encodeURIComponent(meta.channelId||'')}&offset=0`);
      match=listed.items.find(i=>i.thread===meta.threadId);
    }
    if(match){
      go('workspace');
      await showConversation(match.id);
      return;
    }
    toast(t('recall.notFoundWorkspace'));
    go('workspace');
    $('#search').value=title||'';
    syncSearchClear();
    query=$('#search').value;offset=0;
    await loadList();
  }catch(e){toast(e.message);}
}

function evidenceCard(e){
  const card=el('div','card');
  const head=el('div','evidence-card-head'),badges=el('div','evidence-head-badges');
  badges.append(badge(e.meta.channelId));
  if(typeof e.score==='number')badges.append(el('span','score-pill',t('recall.relevance',{pct:Math.round(e.score*100)})));
  if(e.truncated)badges.append(el('span','score-pill',t('recall.truncated')));
  const openBtn=el('button','secondary',t('recall.openInWorkspace'));
  openBtn.type='button';
  openBtn.onclick=()=>void openConversationByMeta(e.meta);
  head.append(badges,openBtn);
  card.append(
    head,
    el('h2','',visibleConversationText(e.meta.title)||t('workspace.untitled')),
    el('div','evidence-meta',`${e.meta.sourcePath} · ${date(e.meta.lastActiveAt)}`),
    el('div','evidence-text',visibleConversationText(e.text)||t('recall.envOnly'))
  );
  return card;
}

function updateTokenMeter(tokens=0){
  const used=Math.ceil(Number(tokens)||0);
  const pct=Math.min(100,Math.round((used/9600)*100));
  $('#token-meter-text').textContent=t('recall.tokenMeter',{used:used.toLocaleString(),pct});
  $('#token-meter-fill').style.width=pct+'%';
}
function renderRecallResults(r){
  if(!r)return;
  const output=$('#recall-results');
  output.replaceChildren(el('p','',t('recall.resultsSummary',{
    count:r.evidence.length,
    tokens:Math.ceil(r.estimatedTokens),
    tz:r.timeZone,
    partial:r.partial?t('recall.partialWarning'):''
  })));
  for(const e of r.evidence)output.append(evidenceCard(e));
  if(!r.evidence.length)output.append(el('div','card',t('recall.noResults')));
}
$('#new-context').onclick=()=>{
  processId=undefined;
  lastRecallResult=null;
  $('#copy-recall-results').hidden=true;
  updateTokenMeter(0);
  $('#context-label').textContent=t('recall.contextReset');
};
$('#copy-recall-results')?.addEventListener('click',async()=>{
  if(!lastRecallResult?.evidence?.length)return;
  const text=lastRecallResult.evidence.map((e,i)=>`[${i+1}] ${e.meta.title} (${sourcePlainName(e.meta.channelId)})\n${e.text}`).join('\n\n---\n\n');
  try{await navigator.clipboard.writeText(text);toast(t('recall.copiedHits'));}catch{toast(t('toast.clipboardError'));}
});
$('#recall-form').onsubmit=async event=>{
  event.preventDefault();
  if(busy)return;
  if($('#keyword-input')?.value.trim())addKeywordFromInput();
  busy=true;
  const button=$('#recall-submit');button.disabled=true;button.textContent=t('recall.running');
  try{
    const input={query:$('#query').value,alternatives:$('#alternatives').value.split('\n').map(s=>s.trim()).filter(Boolean)};
    if(processId)input.process_id=processId;
    for(const k of ['from','to'])if($('#'+k).value)input[k]=$('#'+k).value;
    if($('#recall-source').value)input.sources=[$('#recall-source').value];
    const r=await api('recall',input);
    processId=r.process_id;
    lastRecallResult=r;
    $('#context-label').textContent=t('recall.contextActive',{id:processId});
    updateTokenMeter(r.estimatedTokens);
    $('#copy-recall-results').hidden=!r.evidence.length;
    renderRecallResults(r);
    await Promise.all([refreshState(),loadActivity()]);
  }catch(e){toast(e.message);}
  finally{busy=false;button.disabled=false;button.textContent=t('recall.submit');}
};

async function loadActivity(target=$('#activity-list')){
  const rows=await api('activity'),root=target;
  root.replaceChildren();
  if(!rows.length){root.append(el('div','card',t('recall.auditEmpty')));return;}
  for(const r of rows){
    const card=el('div','card'),head=el('div','activity-head');
    head.append(badge(r.caller),el('small','',date(r.created)+' · '+(({committed:t('recall.status.committed'),prepared:t('recall.status.prepared'),abandoned:t('recall.status.abandoned')})[r.status]||r.status)));
    card.append(head,el('div','activity-query',r.query),el('p','',t('recall.auditCardMeta',{count:r.payload.evidence.length,process:r.process.slice(0,8)})));
    const details=el('details');details.append(el('summary','',t('recall.auditSnapshotSummary')));
    for(const e of r.payload.evidence)details.append(evidenceCard(e));
    card.append(details);
    root.append(card);
  }
}
$('#refresh-activity')?.addEventListener('click',()=>{void loadActivity().catch(e=>toast(e.message));});

/* Media Preview */
function renderMessageImage(image){
  const figure=el('figure','message-image');
  if(!image.id){figure.classList.add('image-unavailable');figure.append(el('span','',image.alt||t('media.imageFallback')),el('small','',image.reason||t('media.originalUnavailable')));return figure;}
  const button=el('button','image-thumbnail'),img=el('img');img.src='/api/images/'+encodeURIComponent(image.id);img.alt=image.alt||t('media.altDefault');img.loading='lazy';button.setAttribute('aria-label',t('media.zoomAria',{alt:img.alt}));button.append(img);figure.append(button);
  img.onerror=()=>{figure.classList.add('image-unavailable');figure.replaceChildren(el('span','',t('media.unavailable')),el('small','',t('media.unavailableReason')));};
  button.onclick=()=>{const preview=$('#image-preview');$('#image-preview-error').hidden=true;preview.hidden=false;preview.alt=img.alt;preview.onerror=()=>{preview.hidden=true;$('#image-preview-error').hidden=false;};preview.src=img.src;$('#image-dialog').showModal();};
  return figure;
}
$('#close-image').onclick=()=>$('#image-dialog').close();
$('#image-dialog').onclick=e=>{if(e.target===$('#image-dialog')){const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)e.target.close();}};

/* System: History & Storage Insights */
const shiftHistoryDay=(day,n)=>{const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
const todayDay=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
$('#history-days').onchange=()=>{historyPeriod=Number($('#history-days').value);historyOffset=0;void loadHistory().catch(e=>toast(e.message));};
$('#history-prev').onclick=()=>{historyEnd=shiftHistoryDay(historyEnd||todayDay(),-historyPeriod);historyDay=historyEnd;historyOffset=0;void loadHistory().catch(e=>toast(e.message));};
$('#history-next').onclick=()=>{historyEnd=[shiftHistoryDay(historyEnd||todayDay(),historyPeriod),todayDay()].sort()[0];historyDay=historyEnd;historyOffset=0;void loadHistory().catch(e=>toast(e.message));};
$('#history-more').onclick=()=>{historyOffset+=50;void loadHistory(true).catch(e=>toast(e.message));};
const formatBytes=bytes=>bytes>=1048576?(bytes/1048576).toFixed(1)+' MB':bytes>=1024?(bytes/1024).toFixed(1)+' KB':bytes+' B';

async function loadHistory(append=false){
  const ticket=++historyRequest;
  $('#history-error').hidden=true;
  const params=new URLSearchParams({days:String(historyPeriod),offset:String(historyOffset)});
  if(historyEnd)params.set('end',historyEnd);
  if(historyDay&&(!historyEnd||historyDay<=historyEnd)&&historyDay>=shiftHistoryDay(historyEnd||todayDay(),1-historyPeriod))params.set('day',historyDay);
  let data;
  try{data=await api('history?'+params);}
  catch(e){$('#history-error').textContent=e.message;$('#history-error').hidden=false;return;}
  if(ticket!==historyRequest)return;
  historyEnd=data.end;historyDay=data.day;$('#history-next').disabled=data.end>=data.today;

  const summary=$('#history-storage-summary');summary.replaceChildren();
  for(const [name,value] of [[t('stats.metricConvs'),data.storage.conversations.toLocaleString()],[t('stats.metricMsgs'),data.storage.messages.toLocaleString()],[t('stats.metricPlatforms'),data.storage.platforms],[t('stats.metricDisk'),formatBytes(data.storage.bytes)]]){
    const box=el('div');box.append(el('span','',name),el('strong','',String(value)));summary.append(box);
  }
  const distRoot=$('#history-distribution');distRoot.replaceChildren();
  for(const part of data.storage.distribution){
    const row=el('div','distribution-row'),body=el('div','distribution-body'),head=el('div','distribution-head'),progress=el('div','distribution-track'),fill=el('span'),ratio=data.storage.messages?Math.round(part.messages/data.storage.messages*100):0;
    const strong=el('strong');strong.append(sourceLabel(part.source));
    head.append(strong,el('span','',t('stats.distItem',{convs:part.conversations,msgs:part.messages.toLocaleString()})));
    fill.style.width=ratio+'%';fill.style.background=colors[part.source]||'#6480ea';
    progress.append(fill);body.append(head,progress);
    row.append(aiLogo(part.source),body,el('span','distribution-percent',ratio+'%'));
    distRoot.append(row);
  }
  if(!data.storage.distribution.length)distRoot.append(el('p','history-empty',t('stats.distEmpty')));

  const [,month,day]=data.day.split('-');
  $('#history-day-title').textContent=t('stats.monthDay',{month:Number(month),day:Number(day)});
  $('#history-day-relative').textContent=data.day===data.today?t('workspace.today'):data.day;
  const chart=$('#history-chart');chart.replaceChildren();
  const max=Math.max(1,...data.daily.map(d=>Object.values(d.counts).reduce((a,b)=>a+b,0)));
  const scale=max<=5?5:Math.ceil(max/Math.pow(10,Math.floor(Math.log10(max))))*Math.pow(10,Math.floor(Math.log10(max)));
  const axis=el('div','chart-axis');axis.append(el('span','',scale.toLocaleString()),el('span','',Math.round(scale/2).toLocaleString()),el('span','','0'));chart.append(axis);
  const scroller=el('div','chart-scroller'),columns=el('div','chart-columns');if(data.days===30)columns.classList.add('thirty-days');
  for(const d of data.daily){
    const column=el('button','chart-column'+(d.day===data.day?' selected':'')),stack=el('div','bar-stack'),total=Object.values(d.counts).reduce((a,b)=>a+b,0);
    column.type='button';column.title=t('stats.barTitle',{day:d.day,total});column.setAttribute('aria-label',column.title);column.setAttribute('aria-pressed',String(d.day===data.day));
    for(const source of data.sources){const value=d.counts[source]||0;if(!value)continue;const segment=el('span','bar-segment');segment.style.height=(value/scale*100)+'%';segment.style.background=colors[source]||'#6480ea';stack.append(segment);}
    column.append(stack,el('span','chart-date',`${Number(d.day.slice(5,7))}/${Number(d.day.slice(8))}`));
    column.onclick=()=>{historyDay=d.day;historyOffset=0;void loadHistory().catch(e=>toast(e.message));};
    columns.append(column);
  }
  scroller.append(columns);chart.append(scroller);
  const legend=$('#history-legend');legend.replaceChildren();
  for(const item of data.totals){const label=el('span'),dot=el('i');dot.style.background=colors[item.source]||'#6480ea';label.append(dot,sourceLabel(item.source),document.createTextNode(t('stats.legendItem',{count:item.messages.toLocaleString()})));legend.append(label);}
  const records=$('#history-records');if(!append)records.replaceChildren();
  for(const r of data.records){
    const row=el('button','timeline-row'),copy=el('span','row-copy'),sub=el('small');
    sub.append(sourceLabel(r.source),document.createTextNode(t('stats.ingestedCount',{count:r.messages})));
    copy.append(el('strong','',visibleConversationText(r.title)||t('workspace.untitled')),sub);
    row.append(aiLogo(r.source),copy,el('time','',date(r.created)));
    row.disabled=!r.conversationId;
    row.onclick=()=>{go('workspace');void showConversation(r.conversationId);};
    records.append(row);
  }
  if(!data.totalRecords)records.append(el('p','history-empty',t('stats.eventsEmpty')));
  $('#history-more').hidden=historyOffset+data.records.length>=data.totalRecords;
}

/* System: Preferences & Schedule */
let settingsInfo=null,lastScheduleConfig=null;
function renderSettingsInfo(){
  if(!settingsInfo)return;
  $('#data-location').textContent=settingsInfo.dataDir;
  $('#settings-version').textContent=settingsInfo.version;
  $('#about-version-line').textContent=t('about.versionText',{version:settingsInfo.version});
  $('#open-data').textContent=settingsInfo.canOpenDataDir?t('settings.openFolder'):t('settings.copyPath');
  $('#startup-setting').disabled=!settingsInfo.startupSupported;
  $('#startup-setting').checked=settingsInfo.startupEnabled;
  $('#startup-help').textContent=t(settingsInfo.startupSupported?'settings.startupSupported':'settings.startupDesktopOnly');
  $('#background-setting').disabled=!settingsInfo.backgroundSupported;
  $('#background-setting').checked=Boolean(settingsInfo.backgroundEnabled);
  $('#background-help').textContent=t(settingsInfo.backgroundSupported?'settings.backgroundSupported':'settings.backgroundDesktopOnly');
}
async function openSettings(){
  void loadSchedule();
  try{
    settingsInfo=await api('preferences');
    renderSettingsInfo();
  }catch(e){$('#data-location').textContent=t('settings.dataDirError');toast(e.message);}
}
$('#manage-sources').onclick=()=>go('pipeline');
$('#open-data').onclick=async()=>{
  if(!settingsInfo)return;
  try{
    if(settingsInfo.canOpenDataDir){await api('open-data',{});toast(t('toast.folderOpened'));}
    else{await navigator.clipboard.writeText(settingsInfo.dataDir);toast(t('toast.pathCopied'));}
  }catch(e){toast(e.message||t('toast.copyPathFailed'));}
};
$('#startup-setting').onchange=async()=>{
  const input=$('#startup-setting'),wanted=input.checked;input.disabled=true;
  try{const result=await api('startup',{enabled:wanted});input.checked=result.enabled;toast(t(result.enabled?'toast.startupOn':'toast.startupOff'));}
  catch(e){input.checked=!wanted;toast(e.message);}
  finally{input.disabled=!settingsInfo?.startupSupported;}
};
$('#background-setting').onchange=async()=>{
  const input=$('#background-setting'),wanted=input.checked;input.disabled=true;
  try{const result=await api('background',{enabled:wanted});input.checked=result.enabled;toast(t(result.enabled?'toast.bgOn':'toast.bgOff'));}
  catch(e){input.checked=!wanted;toast(e.message);}
  finally{input.disabled=!settingsInfo?.backgroundSupported;}
};
$('#about-app').onclick=()=>$('#about-dialog').showModal();
for(const id of ['close-about','about-done'])$('#'+id).onclick=()=>$('#about-dialog').close();
const aboutDialog=$('#about-dialog');
aboutDialog.addEventListener('close',()=>{if(!$('#settings').hidden)$('#about-app').focus();});
aboutDialog.addEventListener('click',e=>{if(e.target===aboutDialog){const r=aboutDialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)aboutDialog.close();}});

onLangChange(()=>{
  applyI18n();
  updateLangUI();
  applyTheme(readThemePref());
  $('#workspace-title').textContent=t('pageTitle.'+currentPage);
  syncPortLabel();
  syncStatusLabel();
  lastFilterSignature=null;
  syncSourceFilters(state?.activeSources||[]);

  const openSources=new Set([...sourceViews.entries()].filter(([,v])=>!v.panel.hidden).map(([id])=>id));
  sourceViews.clear();
  $('#connection-list').replaceChildren();
  const openInterop=new Set([...interopViews.entries()].filter(([,v])=>!v.panel.hidden).map(([id])=>id));
  interopViews.clear();
  $('#interop-clients').replaceChildren();
  void sourceCards().then(()=>{for(const id of openSources){const v=sourceViews.get(id);if(v){v.panel.hidden=false;v.expand.setAttribute('aria-expanded','true');v.configBtn.textContent=t('pipeline.dirCollapse');}}});
  void loadInterop().then(()=>{for(const id of openInterop){const v=interopViews.get(id);if(v){v.panel.hidden=false;v.expand.setAttribute('aria-expanded','true');}}});

  void loadList();
  if(selected)void showConversation(selected);
  syncKeywordChips();
  updateTokenMeter(lastRecallResult?.estimatedTokens||0);
  $('#context-label').textContent=processId?t('recall.contextActive',{id:processId}):t('recall.contextInitial');
  $('#recall-submit').textContent=busy?t('recall.running'):t('recall.submit');
  if(lastRecallResult)renderRecallResults(lastRecallResult);
  void loadActivity();
  if(currentPage==='stats')void loadHistory();
  if(lastScheduleConfig)showSchedule(lastScheduleConfig);
  renderSettingsInfo();
});

if(new URLSearchParams(location.search).get('desktop')==='1')document.body.classList.add('desktop');
await refreshState();
await loadList();
go(pageFromHash(),true);
setInterval(async()=>{
  try{
    const was=state?.sync.running;
    await refreshState();
    if(was&&!state.sync.running){
      offset=0;
      await loadList();
      toast(t('toast.syncFinished',{changed:state.sync.changed,issues:state.sync.issues.length}));
    }
  }catch{/* server unavailable: retain current UI */}
},2500);

function recordDay(ts){
  const day=formatDateOnly(ts),today=new Date(),yesterday=new Date();
  yesterday.setDate(today.getDate()-1);
  return day===formatDateOnly(today)?t('workspace.today'):day===formatDateOnly(yesterday)?t('workspace.yesterday'):day;
}
function renderText(text){
  const node=el('div','message-text markdown');
  node.innerHTML=DOMPurify.sanitize(marked.parse(text),{FORBID_TAGS:['img','iframe','style','form','input'],FORBID_ATTR:['style']});
  for(const a of node.querySelectorAll('a')){a.target='_blank';a.rel='noopener noreferrer';}
  for(const pre of node.querySelectorAll('pre')){
    const wrap=el('div','code-block-wrap');
    const copy=el('button','code-copy-btn',t('workspace.copyCode'));
    copy.type='button';
    copy.onclick=async()=>{
      try{
        await navigator.clipboard.writeText(pre.textContent||'');
        copy.textContent=t('workspace.copied');
        setTimeout(()=>{copy.textContent=t('workspace.copyCode');},1600);
      }catch{toast(t('toast.clipboardError'));}
    };
    pre.replaceWith(wrap);
    wrap.append(pre,copy);
  }
  return node;
}

function buildOutline(pane){
  outlineObserver?.disconnect();
  document.querySelector('.conversation-outline')?.remove();
  const questions=[...pane.querySelectorAll('.message.user')];
  if(!questions.length)return;
  const rail=el('div','conversation-outline'),bars=el('div','outline-bars'),menu=el('div','outline-menu');
  menu.append(el('div','outline-title',t('workspace.outlineTitle',{count:questions.length})));
  const buttons=[];
  questions.forEach((q,i)=>{
    const text=q.querySelector('.message-text')?.textContent||t('workspace.outlineImageFallback'),bar=el('button','outline-bar'),item=el('button','outline-item',`${i+1}　${text.replace(/\s+/g,' ').slice(0,90)}`);
    bar.type='button';item.type='button';
    bar.setAttribute('aria-label',t('workspace.outlineJumpAria',{num:i+1}));item.title=text.slice(0,180);
    const jump=()=>q.scrollIntoView({behavior:'smooth',block:'start'});
    bar.onclick=jump;item.onclick=jump;bars.append(bar);menu.append(item);buttons.push([bar,item]);
  });
  rail.append(bars,menu);document.body.append(rail);
  const activate=i=>buttons.forEach((pair,j)=>pair.forEach(b=>b.classList.toggle('active',i===j)));
  activate(0);
  outlineObserver=new IntersectionObserver(entries=>{
    for(const entry of entries)if(entry.isIntersecting)activate(questions.indexOf(entry.target));
  },{root:pane,rootMargin:'0px 0px -65% 0px'});
  questions.forEach(q=>outlineObserver.observe(q));
}

function showSchedule(config){
  if(!config)return;
  lastScheduleConfig=config;
  if(!scheduleDirty&&!schedulePending){$('#schedule-enabled').checked=config.enabled;$('#schedule-interval').value=config.intervalMinutes;}
  $('#schedule-status').textContent=!config.enabled?t('schedule.disabled'):state?.sync.running?t('schedule.running'):config.nextRun?t('schedule.nextRun',{time:date(config.nextRun)}):t('schedule.waiting');
}
async function loadSchedule(){try{showSchedule(await api('sync-schedule'));}catch(e){$('#schedule-status').textContent=t('schedule.loadError',{msg:e.message});}}
for(const id of ['schedule-enabled','schedule-interval'])$('#'+id).oninput=()=>{scheduleDirty=true;};
$('#sync-schedule-form').onsubmit=async event=>{
  event.preventDefault();if(schedulePending)return;
  const minutes=Number($('#schedule-interval').value);
  if(!Number.isInteger(minutes)||minutes<1||minutes>1440){toast(t('schedule.invalidMinutes'));return;}
  schedulePending=true;$('#schedule-save').disabled=true;
  try{
    const result=await api('sync-schedule',{enabled:$('#schedule-enabled').checked,intervalMinutes:minutes});
    scheduleDirty=false;toast(t('schedule.saved'));showSchedule(result);
  }catch(e){toast(e.message);}
  finally{schedulePending=false;$('#schedule-save').disabled=false;}
};

function highlightMatches(root){
  for(const mark of root.querySelectorAll('mark.search-hit'))mark.replaceWith(document.createTextNode(mark.textContent));
  root.normalize();
  const terms=[...new Set(query.trim().split(/\s+/).filter(Boolean))].sort((a,b)=>b.length-a.length);
  if(!terms.length)return;
  const escape=value=>value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const pattern=new RegExp(terms.map(escape).join('|'),'giu');
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);const nodes=[];
  while(walker.nextNode())if(!walker.currentNode.parentElement.closest('button,.source-path,.message-head,.conv-source-tag,script,style'))nodes.push(walker.currentNode);
  for(const node of nodes){
    const text=node.data;const matches=[...text.matchAll(pattern)];if(!matches.length)continue;
    const fragment=document.createDocumentFragment();let start=0;
    for(const match of matches){fragment.append(document.createTextNode(text.slice(start,match.index)),el('mark','search-hit',match[0]));start=match.index+match[0].length;}
    fragment.append(document.createTextNode(text.slice(start)));node.replaceWith(fragment);
  }
}
