import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import vm from 'node:vm';
const root=new URL('../../',import.meta.url),publicDir=new URL('../public/',import.meta.url);
test('all HTML JS and CSS references share a reproducible, content-versioned release',()=>{
 execFileSync(process.execPath,['scripts/prepare_online_release.mjs'],{cwd:root,stdio:'pipe'});
 execFileSync(process.execPath,['scripts/prepare_online_release.mjs','--check'],{cwd:root,stdio:'pipe'});
 const version=JSON.parse(readFileSync(new URL('release.json',publicDir))).version;
 for(const page of ['index.html','account.html']){
  const html=readFileSync(new URL(page,publicDir),'utf8');
  assert.ok(html.includes(`name="ih-release" content="${version}"`));
  for(const match of html.matchAll(/(?:src|href)="(\/[^"?#]+\.(?:js|css))\?v=([a-f0-9]+)"/g)){
   const bytes=readFileSync(new URL('.'+match[1],publicDir));
   assert.equal(match[2],createHash('sha256').update(bytes).digest('hex').slice(0,16));
  }
  assert.ok(!/(?:src|href)="\/[^"?]+\.(?:js|css)"/.test(html),'unversioned asset in '+page);
 }
 assert.match(readFileSync(new URL('_headers',publicDir),'utf8'),/Cache-Control: no-cache, max-age=0, must-revalidate/);
});
test('blocked browser storage keeps room and guest state in memory without throwing',()=>{
 const window={};
 Object.defineProperty(window,'localStorage',{get(){throw Error('blocked');}});
 Object.defineProperty(window,'sessionStorage',{get(){throw Error('blocked');}});
 vm.runInNewContext(readFileSync(new URL('browser-storage.js',publicDir),'utf8'),{window,Map,Object,String});
 for(const store of [window.ihStorage.local,window.ihStorage.session]){
  store.setItem('room','TEST23');assert.equal(store.getItem('room'),'TEST23');
  store.removeItem('room');assert.equal(store.getItem('room'),null);
 }
});
