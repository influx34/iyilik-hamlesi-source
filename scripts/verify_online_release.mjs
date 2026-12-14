// Read-only production deployment check. Does not create accounts, rooms or mail.
// User-agent checks detect divergent assets; they are not physical-device tests.
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
export const clients=[
 ['desktop-chromium','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'],
 ['desktop-firefox','Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0'],
 ['mac-safari','Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15'],
 ['iphone-safari','Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'],
 ['ipad-safari','Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'],
 ['android-chrome','Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36']
];
export async function checkClientRelease(origin,name,userAgent,root,fetchImpl=fetch){
 const expected=JSON.parse(readFileSync(resolve(root,'release.json'),'utf8')).version;
 const get=async path=>{
  const response=await fetchImpl(new URL(path,origin),{
   headers:{'user-agent':userAgent,'cache-control':'no-cache'},
   redirect:'follow',signal:AbortSignal.timeout(15000)
  });
  assert.equal(response.status,200,`${name}: ${path} returned ${response.status}`);
  assert.match(response.headers.get('cache-control')||'',/no-cache|no-store/i,
   `${name}: ${path} missing revalidation policy`);
  return response;
 };
 const manifest=await (await get('/release.json')).json();
 assert.equal(manifest.version,expected,`${name}: deployed release is stale`);
 const resources=new Map();
 for(const [url,file] of [['/','index.html'],['/account.html','account.html']]){
  const body=await (await get(url)).text();
  assert.equal(body,readFileSync(resolve(root,file),'utf8'),`${name}: ${file} differs from tested build`);
  assert.ok(body.includes(`name="ih-release" content="${expected}"`),`${name}: ${file} has wrong release marker`);
  for(const m of body.matchAll(/\b(?:src|href)=["'](\/[^"']+\.(?:js|css)\?v=([a-f0-9]{16}))["']/g)){
   resources.set(m[1],m[2]);
  }
 }
 assert.ok(resources.size>0,`${name}: versioned assets missing`);
 for(const [url,digest] of resources){
  const path=new URL(url,origin).pathname;
  const bytes=Buffer.from(await (await get(url)).arrayBuffer());
  assert.equal(hash(bytes).slice(0,16),digest,`${name}: ${path} has stale bytes`);
  assert.equal(hash(bytes),hash(readFileSync(resolve(root,'.'+path))),`${name}: ${path} differs from tested build`);
 }
 return {client:name,version:expected,htmlPages:2,verifiedAssets:resources.size,passed:true};
}
async function main(){
 const root=resolve(import.meta.dirname,'../online/public');
 const origin=process.env.IH_TEST_ORIGIN||'http://localhost:8787';
 const url=new URL(origin);
 if(url.protocol!=='https:'||url.username||url.password)throw Error('HTTPS origin without credentials required');
 const results=[];
 for(const [name,ua] of clients){
  const result=await checkClientRelease(origin,name,ua,root);
  results.push(result);console.log('PASS '+JSON.stringify(result));
 }
 const dir=resolve(import.meta.dirname,'../test-results');mkdirSync(dir,{recursive:true});
 writeFileSync(resolve(dir,'production-release.json'),JSON.stringify({origin,results},null,2)+'\n');
 console.log('PASS: all six production client profiles received the same tested release; no application data was written.');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 main().catch(err=>{console.error(err.message);process.exitCode=1;});
}
