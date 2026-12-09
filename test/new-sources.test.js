import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,mkdir,writeFile,rm,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {discover,parseSource,readSourceIndex,readSourceStable} from '../src/adapters.js';
import {start} from '../src/server.js';
import '../extension/lib/core.js';

const BASE32='abcdefghijklmnopqrstuvwxyz234567';
function encodeBase32(str){
  const bytes=Buffer.from(str,'utf8');
  let bits=0,val=0,out='';
  for(const b of bytes){
    val=(val<<8)|b;bits+=8;
    while(bits>=5){out+=BASE32[(val>>>(bits-5))&31];bits-=5;}
  }
  if(bits>0)out+=BASE32[(val<<(5-bits))&31];
  return out;
}

test('grok-bot adapter discovers replicas, resolves roster titles, filters sensitive messages and serves MCP recall',async()=>{
  const root=await realpath(await mkdtemp(join(tmpdir(),'memo-grokbot-')));
  const appDir=join(root,'app'),persistence=join(appDir,'sand-client-persistence');
  await mkdir(persistence,{recursive:true});
  try{
    const agentId='271ce7db-51e9-4b59-aa00-867f4e7537ac';
    const replicaName=encodeBase32(`sand.client.slice.account.test.transcript.replicas.${agentId}`)+'.blob';
    const rosterName=encodeBase32('sand.client.slice.account.test.roster.last-roster')+'.blob';
    const noiseName=encodeBase32('sand.client.slice.account.test.send-journal')+'.blob';
    const replica={
      schemaVersion:1,
      value:{
        persistedAt:1795000000000,
        entries:[
          {kind:'send-message',id:'t1s0',message:{type:'text',content:'你好，我是 Grok Bot 研究员'},timestampMs:1793547330000},
          {kind:'message',id:'t2u',role:'user',content:'分析 Solana RPC 延迟方案',timestampMs:1793549000000},
          {kind:'send-message',id:'t2s1',message:{type:'widget',widget:{prompt:'选择哪个节点地区？',options:[{label:'Tokyo'}]}},timestampMs:1793549010000},
          {kind:'send-message',id:'t2s2',message:{type:'secret-request',secretRequest:{label:'API Key'}},timestampMs:1793549020000},
          {kind:'send-message',id:'t2s3',message:{type:'user-form',formRequest:{title:'Login'}},timestampMs:1793549030000},
          {kind:'send-message',id:'t2s4',message:{type:'auto-review-approval',approval:{summary:'Claim'}},timestampMs:1793549040000},
          {kind:'send-message',id:'t2s5',message:{type:'local-tool-permission',ask:{action:'run'}},timestampMs:1793549050000},
          {kind:'send-message',id:'t2s6',message:{type:'connector',connector:'Notion'},timestampMs:1793549060000},
          {kind:'user-attachment',id:'t2ua',file_path:'/tmp/a.jpg',timestampMs:1793549070000},
          {kind:'event',id:'ev1',event:{type:'automation-changed'},timestampMs:1793549080000}
        ]
      }
    };
    const roster={schemaVersion:1,value:{rows:[{id:agentId,name:'夜班交易研究员'}]}};
    await writeFile(join(persistence,replicaName),JSON.stringify(replica));
    await writeFile(join(persistence,rosterName),JSON.stringify(roster));
    await writeFile(join(persistence,noiseName),JSON.stringify({schemaVersion:1,value:[]}));

    const files=await discover(appDir,'grok-bot');
    assert.deepEqual(files,[join(persistence,replicaName)]);
    const index=await readSourceIndex(appDir,'grok-bot');
    assert.equal(index.titles.get(agentId),'夜班交易研究员');

    const parsed=parseSource(JSON.stringify(replica),'grok-bot',join(persistence,replicaName));
    assert.equal(parsed.meta.channelId,'grok-bot');
    assert.equal(parsed.meta.threadId,agentId);
    assert.equal(parsed.records.length,3);
    assert.deepEqual(parsed.records.map(r=>[r.role,r.text]),[
      ['assistant','你好，我是 Grok Bot 研究员'],
      ['user','分析 Solana RPC 延迟方案'],
      ['assistant','选择哪个节点地区？']
    ]);

    const app=await start({port:0,dataDir:join(root,'data')});
    try{
      const res=await fetch(app.url+'/api/sources/grok-bot',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({path:appDir,enabled:true})});
      assert.equal(res.status,200);
      const syncState=await app.service.sync('grok-bot');
      assert.deepEqual(syncState.issues,[]);
      assert.equal(syncState.changed,1);

      const list=await (await fetch(app.url+'/api/conversations?source=grok-bot')).json();
      assert.equal(list.total,1);
      assert.equal(list.items[0].title,'夜班交易研究员');

      const mcp=await (await fetch(app.url+'/mcp/codex',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'recall',arguments:{query:'Solana RPC',sources:['grok-bot']}}})})).json();
      assert.match(mcp.result.content[0].text,/Solana RPC 延迟方案/);
    }finally{await app.close();}
  }finally{await rm(root,{recursive:true,force:true});}
});

test('antigravity adapter reads brain transcripts, skips subagents, cleans tags, ingests media and serves MCP recall',async()=>{
  const root=await realpath(await mkdtemp(join(tmpdir(),'memo-antigravity-')));
  const agDir=join(root,'ag'),brain=join(agDir,'brain');
  const mainId='11111111-1111-1111-1111-111111111111';
  const subId='22222222-2222-2222-2222-222222222222';
  const fallbackId='33333333-3333-3333-3333-333333333333';
  await mkdir(join(brain,mainId,'.system_generated/logs'),{recursive:true});
  await mkdir(join(brain,subId,'.system_generated/logs'),{recursive:true});
  await mkdir(join(brain,fallbackId,'.system_generated/logs'),{recursive:true});
  await mkdir(join(brain,'tempmediaStorage'),{recursive:true});
  try{
    const png=Buffer.from([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,1,0,0,0,1,8,6,0,0,0,31,21,196,137,0,0,0,10,73,68,65,84,120,156,99,0,1,0,0,5,0,1,13,10,45,180,0,0,0,0,73,69,78,68,174,66,96,130]);
    const shotPath=join(agDir,'shot.png');
    await writeFile(shotPath,png);

    const db=new DatabaseSync(join(agDir,'conversation_summaries.db'));
    db.exec('CREATE TABLE conversation_summaries (conversation_id text PRIMARY KEY, title text NOT NULL, parent_conversation_id text NOT NULL, nesting_depth integer NOT NULL)');
    db.prepare('INSERT INTO conversation_summaries VALUES(?,?,?,?)').run(mainId,'Antigravity 架构讨论','',0);
    db.prepare('INSERT INTO conversation_summaries VALUES(?,?,?,?)').run(subId,'子代理任务',mainId,1);
    db.close();

    const mainRows=[
      {step_index:0,source:'USER_EXPLICIT',type:'USER_INPUT',created_at:'2026-11-18T08:00:00Z',content:'<CONTEXT_SUMMARY>\nold\n</CONTEXT_SUMMARY>\n<USER_REQUEST>\n实现增量同步索引方案\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nmeta\n</ADDITIONAL_METADATA>',media:[{mime_type:'image/png',uri:shotPath}]},
      {step_index:1,source:'MODEL',type:'PLANNER_RESPONSE',created_at:'2026-11-18T08:00:05Z',content:''},
      {step_index:2,source:'MODEL',type:'GENERIC',created_at:'2026-11-18T08:00:06Z',content:'tool trace output'},
      {step_index:3,source:'SYSTEM',type:'SYSTEM_MESSAGE',created_at:'2026-11-18T08:00:07Z',content:'system note'},
      {step_index:4,source:'MODEL',type:'PLANNER_RESPONSE',created_at:'2026-11-18T08:00:10Z',content:'建议先建立 SQLite 游标表再合并消息。'}
    ].map(JSON.stringify).join('\n');
    await writeFile(join(brain,mainId,'.system_generated/logs/transcript_full.jsonl'),mainRows);
    await writeFile(join(brain,mainId,'.system_generated/logs/transcript.jsonl'),JSON.stringify({step_index:0,source:'USER_EXPLICIT',type:'USER_INPUT',created_at:'2026-11-18T08:00:00Z',content:'<USER_REQUEST>compact</USER_REQUEST>'}));
    await writeFile(join(brain,subId,'.system_generated/logs/transcript_full.jsonl'),JSON.stringify({step_index:0,source:'USER_EXPLICIT',type:'USER_INPUT',created_at:'2026-11-18T08:01:00Z',content:'<USER_REQUEST>subagent prompt</USER_REQUEST>'}));
    await writeFile(join(brain,fallbackId,'.system_generated/logs/transcript.jsonl'),JSON.stringify({step_index:0,source:'USER_EXPLICIT',type:'USER_INPUT',created_at:'2026-11-18T08:02:00Z',content:'无标题会话提问'}));

    const discovered=await discover(agDir,'antigravity');
    assert.deepEqual(discovered,[
      join(brain,mainId,'.system_generated/logs/transcript_full.jsonl'),
      join(brain,subId,'.system_generated/logs/transcript_full.jsonl'),
      join(brain,fallbackId,'.system_generated/logs/transcript.jsonl')
    ].sort());

    const index=await readSourceIndex(agDir,'antigravity');
    assert.equal(index.titles.get(mainId),'Antigravity 架构讨论');
    assert.equal(index.skipped.has(subId),true);

    const parsed=parseSource(mainRows,'antigravity',join(brain,mainId,'.system_generated/logs/transcript_full.jsonl'));
    assert.equal(parsed.meta.threadId,mainId);
    assert.equal(parsed.records.length,2);
    assert.equal(parsed.records[0].text,'实现增量同步索引方案');
    assert.equal(parsed.records[0].images[0].source,shotPath);
    assert.equal(parsed.records[1].text,'建议先建立 SQLite 游标表再合并消息。');

    const app=await start({port:0,dataDir:join(root,'data')});
    try{
      const res=await fetch(app.url+'/api/sources/antigravity',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({path:agDir,enabled:true})});
      assert.equal(res.status,200);
      const syncState=await app.service.sync('antigravity');
      assert.deepEqual(syncState.issues,[]);
      assert.equal(syncState.changed,2);

      const list=await (await fetch(app.url+'/api/conversations?source=antigravity')).json();
      assert.equal(list.total,2);
      const mainConv=list.items.find(i=>i.thread===mainId);
      assert.equal(mainConv.title,'Antigravity 架构讨论');
      const fullConv=await (await fetch(app.url+'/api/conversations/'+mainConv.id)).json();
      assert.ok(fullConv.records[0].images[0].id);

      const mcp=await (await fetch(app.url+'/mcp/codex',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'recall',arguments:{query:'SQLite 游标表',sources:['antigravity']}}})})).json();
      assert.match(mcp.result.content[0].text,/SQLite 游标表/);
    }finally{await app.close();}
  }finally{await rm(root,{recursive:true,force:true});}
});

test('browser grok URL rules, host gating and desktop browser sync work cleanly',async()=>{
  const core=globalThis.MemoCore;
  assert.equal(core.platformFor('https://x.com/i/grok?conversation=4055efd8-cdd8-5d37-bf1b-4d51cb43888b')?.id,'grok');
  assert.equal(core.platformFor('https://x.com/i/grok')?.id,'grok');
  assert.equal(core.platformFor('https://grok.com/c/abc')?.id,'grok');
  assert.equal(core.platformFor('https://www.grok.com/chat/abc')?.id,'grok');
  assert.equal(core.platformFor('https://x.com/home'),null);
  assert.equal(core.platformFor('https://x.com/elonmusk'),null);
  assert.equal(core.platformFor('https://x.com/i/grok_other'),null);
  assert.equal(core.platformFor('https://evil.x.com/i/grok'),null);
  assert.equal(core.platformFor('http://grok.com/c/abc'),null);

  const grokUrl='https://x.com/i/grok?conversation=4055efd8-cdd8-5d37-bf1b-4d51cb43888b&tab=x#top';
  assert.equal(core.canonicalURL(grokUrl),'https://x.com/i/grok?conversation=4055efd8-cdd8-5d37-bf1b-4d51cb43888b');
  assert.equal(core.conversationKey(grokUrl),'grok:4055efd8-cdd8-5d37-bf1b-4d51cb43888b');
  assert.equal(core.conversationKey('https://grok.com/c/thread-1?ref=nav'),'grok:thread-1');
  assert.equal(core.conversationKey('https://x.com/i/grok'),null);

  const root=await mkdtemp(join(tmpdir(),'memo-browser-grok-'));
  const app=await start({port:0,dataDir:root});
  try{
    const extensionId='a'.repeat(32),origin='chrome-extension://'+extensionId,sourceInstanceId=randomUUID();
    const paired=await (await fetch(app.url+'/api/browser-pair',{method:'POST',headers:{'content-type':'application/json',origin,'x-memo-extension':extensionId},body:JSON.stringify({protocol:1,sourceInstanceId})})).json();
    const c=core.reconcile(null,{
      id:'grok:4055efd8-cdd8-5d37-bf1b-4d51cb43888b',
      platform:'grok',
      url:grokUrl,
      title:'Grok 问答',
      messages:[{id:'g1',role:'user',text:'解释 Raft 共识'},{id:'g2',role:'assistant',text:'Raft 将共识分解为 Leader 选举与日志复制。'}]
    });
    const syncRes=await fetch(app.url+'/api/browser-sync',{
      method:'POST',
      headers:{'content-type':'application/json','x-memo-extension':extensionId,origin,authorization:'Bearer '+paired.token},
      body:JSON.stringify({protocol:1,sourceInstanceId,change:{id:c.id,changeId:randomUUID(),sequence:1,action:'upsert',platform:'grok',conversation:c}})
    });
    assert.equal(syncRes.status,200);
    const list=await (await fetch(app.url+'/api/conversations?source=browser-grok')).json();
    assert.equal(list.total,1);
    const mcp=await (await fetch(app.url+'/mcp/codex',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'recall',arguments:{query:'Raft 共识',sources:['browser-grok']}}})})).json();
    assert.match(mcp.result.content[0].text,/Leader 选举/);
  }finally{await app.close();await rm(root,{recursive:true,force:true});}
});

test('gemini-cli adapter discovers jsonl/json sessions and checkpoints, skips subagents and serves MCP recall',async()=>{
  const root=await realpath(await mkdtemp(join(tmpdir(),'memo-geminicli-')));
  const chatsDir=join(root,'proj-abc','chats');
  await mkdir(chatsDir,{recursive:true});
  try{
    const jsonlRows=[
      {type:'session_metadata',sessionId:'gem-main-1',startTime:'2026-12-01T08:00:00Z',kind:'main',summary:'Gemini CLI 缓存策略'},
      {type:'user',id:'g1',timestamp:'2026-12-01T08:00:01Z',content:[{text:'设计本地索引缓存失效机制'}]},
      {type:'gemini',id:'g2',timestamp:'2026-12-01T08:00:05Z',content:[{text:'使用文件 mtime 与内容哈希双校验。'}],thoughts:'private thought',toolCalls:[{name:'read_file'}]},
      {type:'message_update',id:'g2',tokens:{input:10,output:5}}
    ].map(JSON.stringify).join('\n');
    const subagentRows=[
      {type:'session_metadata',sessionId:'gem-sub-1',startTime:'2026-12-01T08:01:00Z',kind:'subagent'},
      {type:'user',id:'s1',timestamp:'2026-12-01T08:01:01Z',content:[{text:'subagent secret prompt'}]}
    ].map(JSON.stringify).join('\n');
    const legacyJson=JSON.stringify({
      sessionId:'gem-legacy-1',
      startTime:'2026-11-30T10:00:00Z',
      lastUpdated:'2026-11-30T10:05:00Z',
      messages:[
        {role:'user',content:'如何迁移历史会话？',timestamp:'2026-11-30T10:00:00Z'},
        {role:'model',content:'先读旧版 JSON 再统一入库。',timestamp:'2026-11-30T10:05:00Z'}
      ]
    });
    const checkpointJson=JSON.stringify({
      history:[
        {role:'user',parts:[{text:'Checkpoint 恢复测试'}]},
        {role:'model',parts:[{text:'已从手动检查点恢复对话上下文。'}]}
      ]
    });

    await writeFile(join(chatsDir,'session-2026-12-01-main.jsonl'),jsonlRows);
    await writeFile(join(chatsDir,'session-2026-12-01-sub.jsonl'),subagentRows);
    await writeFile(join(chatsDir,'session-2026-11-30-legacy.json'),legacyJson);
    await writeFile(join(chatsDir,'checkpoint-restore.json'),checkpointJson);
    await writeFile(join(root,'proj-abc','logs.json'),'[]');

    const files=await discover(root,'gemini-cli');
    assert.equal(files.length,4);

    const parsedJsonl=parseSource(jsonlRows,'gemini-cli',join(chatsDir,'session-2026-12-01-main.jsonl'));
    assert.equal(parsedJsonl.meta.threadId,'gem-main-1');
    assert.equal(parsedJsonl.meta.title,'Gemini CLI 缓存策略');
    assert.equal(parsedJsonl.records.length,2);
    assert.equal(parseSource(subagentRows,'gemini-cli',join(chatsDir,'session-2026-12-01-sub.jsonl')),null);

    const app=await start({port:0,dataDir:join(root,'data')});
    try{
      assert.equal((await fetch(app.url+'/api/sources/gemini-cli',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({path:root,enabled:true})})).status,200);
      const syncState=await app.service.sync('gemini-cli');
      assert.deepEqual(syncState.issues,[]);
      assert.equal(syncState.changed,3);
      const mcp=await (await fetch(app.url+'/mcp/codex',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'recall',arguments:{query:'双校验',sources:['gemini-cli']}}})})).json();
      assert.match(mcp.result.content[0].text,/mtime 与内容哈希双校验/);
      assert.ok(!mcp.result.content[0].text.includes('subagent secret prompt'));
    }finally{await app.close();}
  }finally{await rm(root,{recursive:true,force:true});}
});

test('cline adapter prefers ui_messages, falls back to api_conversation_history, filters tool noise and serves MCP recall',async()=>{
  const root=await realpath(await mkdtemp(join(tmpdir(),'memo-cline-')));
  const tasksDir=join(root,'tasks'),t1=join(tasksDir,'task-101'),t2=join(tasksDir,'task-102');
  await mkdir(t1,{recursive:true});await mkdir(t2,{recursive:true});
  try{
    const uiMsgs=[
      {ts:1796000000000,type:'say',say:'task',text:'排查 Cline MCP 超时问题'},
      {ts:1796000001000,type:'say',say:'reasoning',text:'hidden reasoning'},
      {ts:1796000002000,type:'ask',ask:'tool',text:'{"tool":"read_file"}'},
      {ts:1796000003000,type:'say',say:'text',text:'检查到连接池未设置 keepAlive 超时。'},
      {ts:1796000004000,type:'say',say:'user_feedback',text:'请补充重试上限'},
      {ts:1796000005000,type:'say',say:'completion_result',text:'已添加最多 3 次指数退避重试。'}
    ];
    const apiMsgs=[
      {role:'user',content:[{type:'text',text:'优化 SQLite 只读连接\n<environment_details>\nworkspace info\n</environment_details>'}]},
      {role:'assistant',content:[{type:'thinking',thinking:'internal'},{type:'text',text:'开启只读模式可避免写入锁冲突。'},{type:'tool_use',id:'tu1',name:'write',input:{}}]},
      {role:'user',content:[{type:'tool_result',tool_use_id:'tu1',content:'ok'}]}
    ];
    await writeFile(join(t1,'ui_messages.json'),JSON.stringify(uiMsgs));
    await writeFile(join(t1,'api_conversation_history.json'),JSON.stringify(apiMsgs));
    await writeFile(join(t2,'api_conversation_history.json'),JSON.stringify(apiMsgs));

    const files=await discover(root,'cline');
    assert.deepEqual(files,[join(t1,'ui_messages.json'),join(t2,'api_conversation_history.json')].sort());

    const app=await start({port:0,dataDir:join(root,'data')});
    try{
      assert.equal((await fetch(app.url+'/api/sources/cline',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({path:root,enabled:true})})).status,200);
      const syncState=await app.service.sync('cline');
      assert.deepEqual(syncState.issues,[]);
      assert.equal(syncState.changed,2);
      const list=await (await fetch(app.url+'/api/conversations?source=cline')).json();
      assert.equal(list.total,2);
      const apiConv=await (await fetch(app.url+'/api/conversations/'+list.items.find(i=>i.thread==='task-102').id)).json();
      assert.equal(apiConv.records.length,2);
      assert.equal(apiConv.records[0].text,'优化 SQLite 只读连接');
      assert.equal(apiConv.records[1].text,'开启只读模式可避免写入锁冲突。');

      const mcp=await (await fetch(app.url+'/mcp/codex',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'recall',arguments:{query:'指数退避重试',sources:['cline']}}})})).json();
      assert.match(mcp.result.content[0].text,/最多 3 次指数退避重试/);
    }finally{await app.close();}
  }finally{await rm(root,{recursive:true,force:true});}
});

test('cursor adapter reads multiple composers from state.vscdb, skips subagents and serves MCP recall',async()=>{
  const root=await realpath(await mkdtemp(join(tmpdir(),'memo-cursor-')));
  const storage=join(root,'User','globalStorage');
  await mkdir(storage,{recursive:true});
  const dbPath=join(storage,'state.vscdb');
  try{
    const db=new DatabaseSync(dbPath);
    db.exec('CREATE TABLE cursorDiskKV (key TEXT PRIMARY KEY, value BLOB)');
    const ins=db.prepare('INSERT INTO cursorDiskKV VALUES(?,?)');
    ins.run('composerData:comp-1',JSON.stringify({
      composerId:'comp-1',
      name:'Cursor Composer 并发锁设计',
      createdAt:1796100000000,
      lastUpdatedAt:1796100020000,
      fullConversationHeadersOnly:[{bubbleId:'b1'},{bubbleId:'b2'},{bubbleId:'b3'}]
    }));
    ins.run('bubbleId:comp-1:b1',JSON.stringify({type:1,text:'如何拆分共享状态锁？',createdAt:1796100001000}));
    ins.run('bubbleId:comp-1:b2',JSON.stringify({type:2,text:''}));
    ins.run('bubbleId:comp-1:b3',JSON.stringify({type:2,text:'先按租户分片再做局部串行。',createdAt:1796100015000}));

    ins.run('composerData:comp-2',JSON.stringify({
      composerId:'comp-2',
      name:'Cursor Inline 对话',
      createdAt:1796200000000,
      conversation:[
        {bubbleId:'i1',role:'user',text:'检查路由鉴权边界'},
        {bubbleId:'i2',role:'assistant',text:'校验集中在 server 入口层完成。'}
      ]
    }));
    ins.run('composerData:comp-sub',JSON.stringify({
      composerId:'comp-sub',
      parentComposerId:'comp-1',
      name:'子代理任务'
    }));
    ins.run('bubbleId:comp-sub:sb1',JSON.stringify({type:1,text:'subagent private work'}));
    db.close();

    const files=await discover(root,'cursor');
    assert.deepEqual(files,[dbPath]);
    const read=await readSourceStable(dbPath,'cursor');
    assert.equal(read.conversations.length,2);

    const app=await start({port:0,dataDir:join(root,'data')});
    try{
      assert.equal((await fetch(app.url+'/api/sources/cursor',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({path:root,enabled:true})})).status,200);
      const syncState=await app.service.sync('cursor');
      assert.deepEqual(syncState.issues,[]);
      assert.equal(syncState.changed,2);
      const mcp=await (await fetch(app.url+'/mcp/codex',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'recall',arguments:{query:'租户分片',sources:['cursor']}}})})).json();
      assert.match(mcp.result.content[0].text,/先按租户分片再做局部串行/);
      assert.ok(!mcp.result.content[0].text.includes('subagent private work'));
    }finally{await app.close();}
  }finally{await rm(root,{recursive:true,force:true});}
});

test('opencode adapter supports v1 and v2 opencode.db schemas, skips subagents and serves MCP recall',async()=>{
  const root=await realpath(await mkdtemp(join(tmpdir(),'memo-opencode-')));
  const dbPath=join(root,'opencode.db');
  try{
    const db=new DatabaseSync(dbPath);
    db.exec(`
      CREATE TABLE session (id TEXT PRIMARY KEY, parent_id TEXT, title TEXT, time_created INTEGER, time_updated INTEGER);
      CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, time_created INTEGER, data TEXT);
      CREATE TABLE part (id TEXT PRIMARY KEY, message_id TEXT, data TEXT);
      CREATE TABLE session_v2 (id TEXT PRIMARY KEY, parent_id TEXT, title TEXT, time_created INTEGER, time_updated INTEGER);
      CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, seq INTEGER NOT NULL, type TEXT, data TEXT, time_created INTEGER);
    `);
    db.prepare('INSERT INTO session VALUES(?,?,?,?,?)').run('ses_v1','' ,'OpenCode V1 会话',1796300000000,1796300010000);
    db.prepare('INSERT INTO session VALUES(?,?,?,?,?)').run('ses_sub','ses_v1','Subagent',1796300000000,1796300010000);
    db.prepare('INSERT INTO message VALUES(?,?,?,?)').run('msg_1','ses_v1',1796300001000,JSON.stringify({role:'user'}));
    db.prepare('INSERT INTO message VALUES(?,?,?,?)').run('msg_2','ses_v1',1796300005000,JSON.stringify({role:'assistant'}));
    db.prepare('INSERT INTO message VALUES(?,?,?,?)').run('msg_s1','ses_sub',1796300002000,JSON.stringify({role:'user'}));
    db.prepare('INSERT INTO part VALUES(?,?,?)').run('prt_1','msg_1',JSON.stringify({type:'text',text:'V1 架构怎么增量导入？'}));
    db.prepare('INSERT INTO part VALUES(?,?,?)').run('prt_2','msg_2',JSON.stringify({type:'reasoning',text:'secret reasoning'}));
    db.prepare('INSERT INTO part VALUES(?,?,?)').run('prt_3','msg_2',JSON.stringify({type:'text',text:'通过 part 表按文本块拼接。'}));
    db.prepare('INSERT INTO part VALUES(?,?,?)').run('prt_s1','msg_s1',JSON.stringify({type:'text',text:'opencode subagent secret'}));

    db.prepare('INSERT INTO session_v2 VALUES(?,?,?,?,?)').run('ses_v2','','OpenCode V2 会话',1796400000000,1796400010000);
    db.prepare('INSERT INTO session_message VALUES(?,?,?,?,?,?)').run('m2_1','ses_v2',1,'user',JSON.stringify({text:'V2 协议差异是什么？'}),1796400001000);
    db.prepare('INSERT INTO session_message VALUES(?,?,?,?,?,?)').run('m2_2','ses_v2',2,'assistant',JSON.stringify({text:'V2 将消息顺序收敛为 seq 字段。'}),1796400005000);
    db.close();

    const files=await discover(root,'opencode');
    assert.deepEqual(files,[dbPath]);
    const read=await readSourceStable(dbPath,'opencode');
    assert.equal(read.conversations.length,2);

    const app=await start({port:0,dataDir:join(root,'data')});
    try{
      assert.equal((await fetch(app.url+'/api/sources/opencode',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({path:root,enabled:true})})).status,200);
      const syncState=await app.service.sync('opencode');
      assert.deepEqual(syncState.issues,[]);
      assert.equal(syncState.changed,2);
      const mcp=await (await fetch(app.url+'/mcp/codex',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'recall',arguments:{query:'seq 字段',sources:['opencode']}}})})).json();
      assert.match(mcp.result.content[0].text,/V2 将消息顺序收敛为 seq 字段/);
      assert.ok(!mcp.result.content[0].text.includes('opencode subagent secret'));
    }finally{await app.close();}
  }finally{await rm(root,{recursive:true,force:true});}
});
