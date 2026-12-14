import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {checkClientRelease} from '../../scripts/verify_online_release.mjs';
function fixture(){
 const root=mkdtempSync(join(tmpdir(),'ih-release-check-'));
 const script='console.log("fixture");\n';
 const digest=createHash('sha256').update(script).digest('hex').slice(0,16);
 const version='ih-fixture';
 const html=`<html><head><meta name="ih-release" content="${version}"><script src="/app.js?v=${digest}"></script></head></html>`;
 for(const file of ['index.html','account.html'])writeFileSync(join(root,file),html);
 writeFileSync(join(root,'app.js'),script);
 writeFileSync(join(root,'release.json'),JSON.stringify({version}));
 const state={version,script,cache:'no-cache, max-age=0, must-revalidate',seen:[]};
 return {root,state,close:()=>rmSync(root,{recursive:true,force:true}),
  fetch:async(url,options)=>{
   state.seen.push({path:url.pathname,ua:options.headers['user-agent']});
   const body=url.pathname==='/release.json'?JSON.stringify({version:state.version}):url.pathname==='/app.js'?state.script:html;
   return new Response(body,{headers:{'cache-control':state.cache}});
  }
 };
}
test('production release check validates both pages and asset bytes for the supplied client',async()=>{
 const f=fixture();try{
  const result=await checkClientRelease('https://example.invalid','test','fixture-agent',f.root,f.fetch);
  assert.equal(result.verifiedAssets,1);assert.equal(result.htmlPages,2);assert.equal(result.passed,true);
  assert.equal(f.state.seen.length,4);assert.ok(f.state.seen.every(x=>x.ua==='fixture-agent'));
 }finally{f.close();}
});
test('production release check rejects a stale manifest',async()=>{
 const f=fixture();try{
  f.state.version='ih-old';
  await assert.rejects(checkClientRelease('https://example.invalid','test','fixture',f.root,f.fetch),/deployed release is stale/);
 }finally{f.close();}
});
test('production release check rejects stale JavaScript despite a current HTML version',async()=>{
 const f=fixture();try{
  f.state.script='old-code';
  await assert.rejects(checkClientRelease('https://example.invalid','test','fixture',f.root,f.fetch),/stale bytes/);
 }finally{f.close();}
});
test('production release check rejects responses without cache revalidation',async()=>{
 const f=fixture();try{
  f.state.cache='public, max-age=31536000';
  await assert.rejects(checkClientRelease('https://example.invalid','test','fixture',f.root,f.fetch),/missing revalidation policy/);
 }finally{f.close();}
});
