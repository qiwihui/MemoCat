import {LOCAL_SOURCES} from './adapters.js';
import {BROWSER_SOURCES} from './browser-bridge.js';
export const CLIENTS=[
 {id:'codex',name:'Codex',enabled:true,kind:'toml',location:'~/.codex/config.toml',builtin:true},
 {id:'claude-code',name:'Claude Code',enabled:true,kind:'command',location:'终端执行后，在 Claude Code 中重新加载 MCP',builtin:true},
 {id:'antigravity',name:'Antigravity',enabled:false,kind:'json',location:'~/.gemini/antigravity/mcp_config.json',builtin:true},
 {id:'other-local',name:'其他本机 AI',enabled:false,kind:'json',location:'支持 HTTP MCP 的本机客户端配置',builtin:true}
];
const SOURCES=[...LOCAL_SOURCES,'demo',...BROWSER_SOURCES];
const RESERVED_CLIENT_IDS=new Set(['preview','demo','all','custom','new','create']);
function customClientDefs(store){
 const list=store.getSetting('interopCustomClients',[]);
 if(!Array.isArray(list))return [];
 return list.filter(c=>c&&typeof c.id==='string'&&/^[a-z0-9][a-z0-9-]{0,47}$/.test(c.id)&&typeof c.name==='string'&&c.name.trim()).map(c=>({
  id:c.id,name:c.name.trim().slice(0,48),enabled:true,kind:'json',location:'支持 HTTP MCP 的本机客户端配置',builtin:false
 }));
}
function allClientDefs(store){return [...CLIENTS,...customClientDefs(store)];}
function slugifyClientId(name){
 return String(name||'').trim().toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,48);
}
export function clientConfig(store,id){const base=allClientDefs(store).find(c=>c.id===id);if(!base)return null;return {...base,sources:null,...store.getSetting('interopClients',{})[id]};}
export function createClient(store,input){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['id','name'].includes(k)))throw new Error('客户端配置无效');
 const name=typeof input.name==='string'?input.name.trim():'';
 if(!name||name.length>48)throw new Error('客户端名称需为 1–48 个字符');
 const rawId=input.id!==undefined&&String(input.id).trim()!==''?String(input.id).trim():slugifyClientId(name);
 if(!/^[a-z0-9][a-z0-9-]{0,47}$/.test(rawId))throw new Error('端点标识仅支持小写字母、数字和连字符（1–48 字符）');
 if(RESERVED_CLIENT_IDS.has(rawId)||allClientDefs(store).some(c=>c.id===rawId))throw new Error('客户端端点已存在或为保留名称');
 const custom=store.getSetting('interopCustomClients',[]);
 const nextCustom=[...(Array.isArray(custom)?custom:[]),{id:rawId,name}];
 store.setSetting('interopCustomClients',nextCustom);
 const all=store.getSetting('interopClients',{});
 store.setSetting('interopClients',{...all,[rawId]:{enabled:true,sources:null}});
 return clientConfig(store,rawId);
}
export function saveClient(store,id,input){
 const base=allClientDefs(store).find(c=>c.id===id);
 if(!base)throw new Error('客户端不存在');
 const allowedKeys=base.builtin?['enabled','sources']:['enabled','sources','name'];
 if(!input||typeof input!=='object'||Array.isArray(input)||!Object.keys(input).length||Object.keys(input).some(k=>!allowedKeys.includes(k)))throw new Error('客户端配置无效');
 if(input.enabled!==undefined&&typeof input.enabled!=='boolean')throw new Error('开关值无效');
 if(input.sources!==undefined&&input.sources!==null&&(!Array.isArray(input.sources)||input.sources.some(s=>!SOURCES.includes(s))))throw new Error('资料来源无效');
 if(input.name!==undefined){
  const name=typeof input.name==='string'?input.name.trim():'';
  if(!name||name.length>48)throw new Error('客户端名称需为 1–48 个字符');
  const custom=store.getSetting('interopCustomClients',[]);
  if(Array.isArray(custom))store.setSetting('interopCustomClients',custom.map(c=>c?.id===id?{...c,name}:c));
 }
 const patch={};
 if(input.enabled!==undefined)patch.enabled=input.enabled;
 if(input.sources!==undefined)patch.sources=input.sources;
 const all=store.getSetting('interopClients',{}),next={...(all[id]||{}),...patch};if(Array.isArray(next.sources))next.sources=[...new Set(next.sources)];
 store.setSetting('interopClients',{...all,[id]:next});return clientConfig(store,id);
}
export function deleteClient(store,id){
 const base=allClientDefs(store).find(c=>c.id===id);
 if(!base)throw new Error('客户端不存在');
 if(base.builtin)throw new Error('内置客户端不能删除');
 const custom=store.getSetting('interopCustomClients',[]);
 store.setSetting('interopCustomClients',(Array.isArray(custom)?custom:[]).filter(c=>c?.id!==id));
 const all={...store.getSetting('interopClients',{})};delete all[id];store.setSetting('interopClients',all);
 const reqs={...store.getSetting('interopRequests',{})};delete reqs[id];store.setSetting('interopRequests',reqs);
 return {ok:true,id};
}
export function scopedArgs(input,client){
 if(!input||typeof input!=='object'||Array.isArray(input))throw new Error('参数必须为对象');
 if(client.sources===null)return input;
 if(!client.sources.length)throw new Error('此 AI 尚未获准读取任何资料来源');
 if(input.sources!==undefined&&!Array.isArray(input.sources))throw new Error('资料来源无效');
 if(input.sources?.some(s=>!client.sources.includes(s)))throw new Error('此 AI 不允许读取请求中的资料来源');
 return {...input,sources:input.sources?.length?input.sources:client.sources};
}
export const samePolicy=(a,b)=>!!b?.enabled&&JSON.stringify(a.sources)===JSON.stringify(b.sources);
function formatClientView(store,origin,base){
 const c=clientConfig(store,base.id),url=origin+'/mcp/'+base.id;
 const config=c.kind==='toml'?`[mcp_servers.memocat]\nurl = "${url}"`:
 c.kind==='command'?`claude mcp add --transport http --scope user memocat ${url}`:JSON.stringify({mcpServers:{'memocat':{type:'http',url}}},null,2);
 const stats=store.db.prepare("SELECT max(d.created) lastRecall,count(*) recalls FROM deliveries d JOIN contexts c ON c.id=d.process WHERE c.caller=? AND d.status='committed'").get(c.id);
 return {...c,url,config,lastRequest:store.getSetting('interopRequests',{})[c.id]||null,...stats};
}
export function clientView(store,origin,id){
 const base=allClientDefs(store).find(c=>c.id===id);
 return base?formatClientView(store,origin,base):null;
}
export function clientViews(store,origin){return allClientDefs(store).map(base=>formatClientView(store,origin,base));}
