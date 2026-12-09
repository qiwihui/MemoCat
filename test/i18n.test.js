import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import * as appI18n from '../public/i18n.js';

function extractHtmlKeys(html){
  const keys=[];
  for(const match of html.matchAll(/data-i18n(?:-[a-z-]+)?="([^"]+)"/g)){
    keys.push(match[1]);
  }
  return [...new Set(keys)];
}

test('app i18n dictionaries have matching keys, non-empty values, and cover all index.html keys',async()=>{
  const zhKeys=Object.keys(appI18n.MESSAGES['zh-CN']).sort();
  const enKeys=Object.keys(appI18n.MESSAGES.en).sort();
  assert.deepEqual(zhKeys,enKeys);
  for(const locale of ['zh-CN','en']){
    for(const key of zhKeys){
      const val=appI18n.MESSAGES[locale][key];
      assert.equal(typeof val,'string',`${locale}:${key} must be string`);
      assert.ok(val.trim().length>0,`${locale}:${key} must not be empty`);
    }
  }
  const indexHtml=await readFile(new URL('../public/index.html',import.meta.url),'utf8');
  for(const key of extractHtmlKeys(indexHtml)){
    assert.ok(key in appI18n.MESSAGES['zh-CN'],`Missing zh-CN key for index.html: ${key}`);
    assert.ok(key in appI18n.MESSAGES.en,`Missing en key for index.html: ${key}`);
  }
});

test('app i18n resolves locales and interpolates placeholders',()=>{
  assert.equal(appI18n.resolveLocale('zh-CN'),'zh-CN');
  assert.equal(appI18n.resolveLocale('en'),'en');

  const prevStorage=globalThis.localStorage;
  const store=new Map();
  globalThis.localStorage={
    getItem:k=>store.get(k)??null,
    setItem:(k,v)=>store.set(k,String(v))
  };
  try{
    appI18n.setLangPref('en',{silent:true});
    assert.equal(appI18n.getLocale(),'en');
    assert.equal(appI18n.t('workspace.resultCount',{count:12}),'12 chats');
    appI18n.setLangPref('zh-CN',{silent:true});
    assert.equal(appI18n.getLocale(),'zh-CN');
    assert.equal(appI18n.t('workspace.resultCount',{count:12}),'12 条');
  }finally{
    globalThis.localStorage=prevStorage;
  }
});

test('extension i18n dictionaries have matching keys, cover HTML files, and localize via MemoI18n',async()=>{
  const code=await readFile(new URL('../extension/lib/i18n.js',import.meta.url),'utf8');
  const scope={
    chrome:{i18n:{getUILanguage:()=>'en-US'}},
    navigator:{language:'en-US'},
    location:{protocol:'https:'}
  };
  runInNewContext(code,scope);
  const extI18n=scope.MemoI18n;
  assert.ok(extI18n);

  const zhKeys=Object.keys(extI18n.MESSAGES['zh-CN']).sort();
  const enKeys=Object.keys(extI18n.MESSAGES.en).sort();
  assert.deepEqual(zhKeys,enKeys);
  for(const locale of ['zh-CN','en']){
    for(const key of zhKeys){
      const val=extI18n.MESSAGES[locale][key];
      assert.equal(typeof val,'string',`${locale}:${key} must be string`);
      assert.ok(val.trim().length>0,`${locale}:${key} must not be empty`);
    }
  }

  for(const file of ['popup.html','sidebar.html','library.html']){
    const html=await readFile(new URL(`../extension/${file}`,import.meta.url),'utf8');
    for(const key of extractHtmlKeys(html)){
      assert.ok(key in extI18n.MESSAGES['zh-CN'],`Missing zh-CN key for ${file}: ${key}`);
      assert.ok(key in extI18n.MESSAGES.en,`Missing en key for ${file}: ${key}`);
    }
  }

  assert.equal(extI18n.resolveLocale('auto'),'en');
  assert.equal(extI18n.resolveLocale('zh-CN'),'zh-CN');
  assert.equal(extI18n.t('popup.captureSaved',{count:5}),'Saved 5 message(s)');
  await extI18n.setLangPref('zh-CN');
  assert.equal(extI18n.t('popup.captureSaved',{count:5}),'已保存 5 条消息');
  assert.equal(extI18n.platformName('yuanbao'),'腾讯元宝');
  await extI18n.setLangPref('en');
  assert.equal(extI18n.platformName('yuanbao'),'Tencent Yuanbao');
});

test('extension manifest _locales cover all __MSG_*__ placeholders',async()=>{
  const manifestRaw=await readFile(new URL('../extension/manifest.json',import.meta.url),'utf8');
  const manifest=JSON.parse(manifestRaw);
  assert.equal(manifest.default_locale,'en');
  assert.ok(manifest.content_scripts[0].js.includes('lib/i18n.js'));
  assert.ok(manifest.web_accessible_resources[0].resources.includes('lib/i18n.js'));

  const msgKeys=[...manifestRaw.matchAll(/__MSG_([A-Za-z0-9_]+)__/g)].map(m=>m[1]);
  assert.ok(msgKeys.length>=3);
  for(const locale of ['en','zh_CN']){
    const msgs=JSON.parse(await readFile(new URL(`../extension/_locales/${locale}/messages.json`,import.meta.url),'utf8'));
    for(const key of msgKeys){
      assert.equal(typeof msgs[key]?.message,'string',`${locale} missing ${key}`);
      assert.ok(msgs[key].message.trim().length>0,`${locale} empty ${key}`);
    }
  }
});
