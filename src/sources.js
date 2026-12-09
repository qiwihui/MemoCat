import {homedir} from 'node:os';
import {join} from 'node:path';

export const LOCAL_SOURCE_DEFS = [
  {id:'codex', defaultRelPath:'.codex', color:'#6c83ec', icon:'/assets/codex.png'},
  {id:'claude-code', defaultRelPath:'.claude/projects', color:'#aa80e2', icon:'/assets/claude-code.png'},
  {id:'grok-bot', defaultRelPath:'Library/Application Support/Grok Bot', color:'#111827', icon:'/assets/grok-bot.png'},
  {id:'antigravity', defaultRelPath:'.gemini/antigravity', color:'#2563eb', icon:'/assets/antigravity.png'},
  {id:'cursor', defaultRelPath:'Library/Application Support/Cursor/User/globalStorage', color:'#0f172a', icon:null},
  {id:'gemini-cli', defaultRelPath:'.gemini/tmp', color:'#4285f4', icon:null},
  {id:'opencode', defaultRelPath:'.local/share/opencode', color:'#10b981', icon:null},
  {id:'cline', defaultRelPath:'Library/Application Support/Code/User/globalStorage/saoudrizwan.claude-dev/tasks', color:'#f59e0b', icon:null}
];

export const LOCAL_SOURCES = LOCAL_SOURCE_DEFS.map(s => s.id);
export const LOCAL_SOURCE_SET = new Set(LOCAL_SOURCES);
export const isLocalSource = id => LOCAL_SOURCE_SET.has(id);
export const defaultSourceConfigs = (home = homedir()) =>
  LOCAL_SOURCE_DEFS.map(s => ({id:s.id, path:join(home, s.defaultRelPath), color:s.color, icon:s.icon}));
