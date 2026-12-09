import {t,onLangChange,formatDate,formatTime} from './i18n.js';

const host=document.getElementById('backup-panel');
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;};
async function api(data){const res=await fetch('/api/browser/config',data===undefined?{}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)}),value=await res.json();if(!res.ok)throw new Error(value.error);return value;}
if(host){
 const card=el('section','','card browser-bridge-card');
 const head=el('div','','bridge-head');
 const titleWrap=el('div','','bridge-title-wrap');
 const heading=el('h2',t('bridge.heading'));
 const badge=el('span',t('bridge.badgeWait'),'bridge-badge');
 titleWrap.append(heading,badge);
 head.append(titleWrap);

 const desc=el('p',t('bridge.desc'));
 const form=el('form');
 const enableLabel=el('label','','bridge-toggle-row');
 const enableText=el('span',t('bridge.enableLabel'));
 const enabled=el('input','','switch');
 enabled.type='checkbox';
 enabled.setAttribute('aria-label',t('bridge.enableLabel'));
 enableLabel.append(enableText,enabled);

 const idLabel=el('label');
 const idLabelText=document.createTextNode(t('bridge.idLabel'));
 const id=el('input','','source-input');
 id.placeholder=t('bridge.idPlaceholder');
 id.readOnly=true;
 id.autocomplete='off';
 idLabel.append(idLabelText,id);

 const actions=el('div','','source-actions');
 const rotate=el('button',t('bridge.rotate'),'secondary');
 const disconnect=el('button',t('bridge.disconnect'),'secondary');
 rotate.type='button';
 disconnect.type='button';
 actions.append(rotate,disconnect);

 const secret=el('input');
 secret.type='hidden';
 secret.readOnly=true;
 secret.setAttribute('aria-label',t('bridge.secretAria'));

 const stats=el('p','','source-config-stats');
 const status=el('p','','bridge-status');
 status.setAttribute('role','status');
 const note=el('p',t('bridge.note',{origin:location.origin}),'source-config-note');

 form.append(enableLabel,idLabel,actions);
 card.append(head,desc,form,secret,stats,status,note);
 host.append(card);

 let updating=false,lastConfig=null;
 const applyStaticLabels=()=>{
  heading.textContent=t('bridge.heading');
  desc.textContent=t('bridge.desc');
  enableText.textContent=t('bridge.enableLabel');
  enabled.setAttribute('aria-label',t('bridge.enableLabel'));
  idLabelText.data=t('bridge.idLabel');
  id.placeholder=t('bridge.idPlaceholder');
  rotate.textContent=t('bridge.rotate');
  disconnect.textContent=t('bridge.disconnect');
  secret.setAttribute('aria-label',t('bridge.secretAria'));
  note.textContent=t('bridge.note',{origin:location.origin});
 };
 const render=c=>{
  lastConfig=c;
  if(!updating){
   id.value=c.extensionId||'';
   enabled.checked=c.enabled;
   secret.value=c.token||'';
   rotate.disabled=disconnect.disabled=!c.extensionId&&!c.token;
  }
  const connected=Boolean(c.enabled&&c.extensionId);
  badge.textContent=!c.enabled?t('bridge.badgeOff'):connected?t('bridge.badgeConnected'):t('bridge.badgeWait');
  badge.classList.toggle('off',!connected);
  stats.textContent=t('bridge.stats',{convs:c.conversations||0,msgs:c.messages||0});
  const pairTime=c.lastPaired?t('bridge.pairedAt',{time:formatTime(c.lastPaired,{hour:'2-digit',minute:'2-digit',second:'2-digit'})}):'';
  const syncPart=c.lastSync
   ?t('bridge.lastSync',{time:formatDate(c.lastSync,{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'})})
   :t('bridge.noSync');
  status.textContent=(!c.enabled?t('bridge.statusDisabled'):c.extensionId?t('bridge.statusConnected',{id:c.extensionId,pairTime}):t('bridge.statusWaiting'))+syncPart;
 };
 onLangChange(()=>{
  applyStaticLabels();
  if(lastConfig)render(lastConfig);
 });
 async function update(patch){
  updating=true;
  enabled.disabled=rotate.disabled=disconnect.disabled=true;
  try{render(await api(patch));}
  catch(e){status.textContent=e.message;}
  finally{updating=false;enabled.disabled=false;}
 }
 async function poll(){if(updating)return;try{render(await api());}catch{}}
 enabled.onchange=()=>void update({enabled:enabled.checked});
 rotate.onclick=()=>{void update({rotate:true});};
 disconnect.onclick=()=>{void update({disconnect:true});};
 void poll();
 setInterval(poll,2000);
 window.addEventListener('focus',poll);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)void poll();});
}
