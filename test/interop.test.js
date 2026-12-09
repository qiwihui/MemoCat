import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {start} from '../src/server.js';
import {localDay} from '../src/service.js';
test('per-client config persists independently and MCP enforces switches, source scopes and caller contexts',async()=>{
 const root=await mkdtemp(join(tmpdir(),'memo-interop-'));let app=await start({port:0,dataDir:root});
 try{
  const post=(path,data)=>fetch(app.url+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)});
  const rpc=(caller,id,name,args)=>post('/mcp/'+caller,{jsonrpc:'2.0',id,method:'tools/call',params:{name,arguments:args}});
  const now=new Date().toISOString(),day=localDay(now);
  for(const source of ['codex','claude-code'])app.store.save({meta:{channelId:source,threadId:'fixture',title:source,createdAt:now,lastActiveAt:now,sourcePath:'/fixture'},records:[{id:'u',seq:0,role:'user',text:'shared topic '+source,ts:now,sourceRef:'/fixture'}]});
  let result=await (await fetch(app.url+'/api/interop')).json();assert.equal(result.clients.length,4);assert.match(result.clients.find(c=>c.id==='codex').config,/\[mcp_servers.memocat\]/);assert.match(result.clients.find(c=>c.id==='claude-code').config,/claude mcp add/);assert.equal(result.clients.find(c=>c.id==='antigravity').enabled,false);assert.ok(result.clients.every(c=>c.url.endsWith('/mcp/'+c.id)));
  assert.equal((await post('/api/interop/claude-code',{enabled:false})).status,200);
  const init={jsonrpc:'2.0',id:0,method:'initialize'};assert.equal((await post('/mcp/claude-code',init)).status,403);assert.equal((await post('/mcp/codex',init)).status,200);assert.equal((await post('/mcp/unconfigured',init)).status,404);
  assert.equal((await post('/api/interop/codex',{sources:['claude-code']})).status,200);
  const scoped=await (await rpc('codex',1,'recall',{query:'shared topic'})).json();assert.match(scoped.result.content[0].text,/shared topic claude-code/);assert.ok(!scoped.result.content[0].text.includes('shared topic codex'));
  const processId=scoped.result.content[0].text.match(/process_id: ([\w-]+)/)[1];
  const forbidden=await (await rpc('codex',2,'recall',{query:'shared',sources:['codex']})).json();assert.equal(forbidden.result.isError,true);
  const list=await (await rpc('codex',3,'list_conversations',{from:day,to:day})).json();const listed=JSON.parse(list.result.content[0].text);assert.equal(listed.items.length,1);assert.equal(listed.items[0].channelId,'claude-code');
  await post('/api/interop/claude-code',{enabled:true});const foreign=await (await rpc('claude-code',4,'recall',{query:'shared',process_id:processId})).json();assert.equal(foreign.result.isError,true);
  await post('/api/interop/codex',{sources:[]});const none=await (await rpc('codex',5,'recall',{query:'shared'})).json();assert.equal(none.result.isError,true);
  assert.equal((await post('/api/interop/codex',{sources:['bad']})).status,400);assert.equal((await post('/api/interop/codex',{enabled:'true'})).status,400);
  result=await (await fetch(app.url+'/api/interop')).json();assert.equal(result.clients.find(c=>c.id==='codex').recalls,1);assert.ok(result.clients.find(c=>c.id==='codex').lastRequest);assert.equal(result.clients.find(c=>c.id==='claude-code').sources,null);
  await app.close();app=await start({port:0,dataDir:root});const persisted=await (await fetch(app.url+'/api/interop')).json();assert.deepEqual(persisted.clients.find(c=>c.id==='codex').sources,[]);
 }finally{await app.close();await rm(root,{recursive:true,force:true});}
});

test('custom named MCP endpoints support create, scoped recall, persistence, validation and delete',async()=>{
 const root=await mkdtemp(join(tmpdir(),'memo-interop-custom-'));let app=await start({port:0,dataDir:root});
 try{
  const post=(path,data)=>fetch(app.url+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)});
  const rpc=(caller,id,name,args)=>post('/mcp/'+caller,{jsonrpc:'2.0',id,method:'tools/call',params:{name,arguments:args}});
  const now=new Date().toISOString(),day=localDay(now);
  for(const source of ['codex','claude-code'])app.store.save({meta:{channelId:source,threadId:'t',title:source,createdAt:now,lastActiveAt:now,sourcePath:'/fixture'},records:[{id:'u',seq:0,role:'user',text:'custom endpoint '+source,ts:now,sourceRef:'/fixture'}]});

  const created=await post('/api/interop',{name:'Cursor Work',id:'cursor-work'});
  assert.equal(created.status,201);
  const createdJson=await created.json();
  assert.equal(createdJson.client.id,'cursor-work');
  assert.equal(createdJson.client.name,'Cursor Work');
  assert.equal(createdJson.client.builtin,false);
  assert.ok(createdJson.client.url.endsWith('/mcp/cursor-work'));

  assert.equal((await post('/api/interop',{name:'Dup',id:'cursor-work'})).status,400);
  assert.equal((await post('/api/interop',{name:'Reserved',id:'preview'})).status,400);
  assert.equal((await post('/api/interop',{name:'Bad',id:'../bad'})).status,400);
  assert.equal((await post('/api/interop',{name:'BadUpper',id:'UPPER'})).status,400);
  assert.equal((await post('/api/interop',{name:'   '})).status,400);

  const autoSlug=await post('/api/interop',{name:'Cherry Studio'});
  assert.equal(autoSlug.status,201);
  assert.equal((await autoSlug.json()).client.id,'cherry-studio');

  assert.equal((await post('/api/interop/cursor-work',{sources:['codex']})).status,200);
  const initRes=await post('/mcp/cursor-work',{jsonrpc:'2.0',id:1,method:'initialize'});
  assert.equal(initRes.status,200);

  const recallRes=await (await rpc('cursor-work',2,'recall',{query:'custom endpoint'})).json();
  assert.match(recallRes.result.content[0].text,/custom endpoint codex/);
  assert.ok(!recallRes.result.content[0].text.includes('custom endpoint claude-code'));
  const pid=recallRes.result.content[0].text.match(/process_id: ([\w-]+)/)[1];

  const foreignRes=await (await rpc('codex',3,'recall',{query:'custom endpoint',process_id:pid})).json();
  assert.equal(foreignRes.result.isError,true);

  const listRes=await (await rpc('cursor-work',4,'list_conversations',{from:day,to:day})).json();
  assert.equal(JSON.parse(listRes.result.content[0].text).items.length,1);

  await app.close();app=await start({port:0,dataDir:root});
  const afterRestart=await (await fetch(app.url+'/api/interop')).json();
  assert.ok(afterRestart.clients.some(c=>c.id==='cursor-work'&&c.builtin===false));
  assert.ok(afterRestart.clients.some(c=>c.id==='cherry-studio'&&c.builtin===false));

  const delBuiltin=await fetch(app.url+'/api/interop/codex',{method:'DELETE'});
  assert.equal(delBuiltin.status,400);

  const delCustom=await fetch(app.url+'/api/interop/cursor-work',{method:'DELETE'});
  assert.equal(delCustom.status,200);
  assert.equal((await post('/mcp/cursor-work',{jsonrpc:'2.0',id:5,method:'initialize'})).status,404);
  const afterDelete=await (await fetch(app.url+'/api/interop')).json();
  assert.ok(!afterDelete.clients.some(c=>c.id==='cursor-work'));
 }finally{await app.close();await rm(root,{recursive:true,force:true});}
});
